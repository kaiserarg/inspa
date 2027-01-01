import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Clip, copyJsxElements, type PasteHints, pasteJsxElements, pasteMessage, pasteStepPrompt } from "../index.js";

let root = "";
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = "";
});

async function project(files: Record<string, string>) {
  root = await mkdtemp(join(tmpdir(), "inspa-paste-"));
  for (const [f, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, f)), { recursive: true });
    await writeFile(join(root, f), text);
  }
}
const read = (f: string) => readFile(join(root, f), "utf8");
/** Where `needle` starts in `file`, the `n`th of them. */
async function src(file: string, needle: string, n = 0) {
  const code = await read(file);
  let i = code.indexOf(needle);
  while (n-- > 0) i = code.indexOf(needle, i + 1);
  if (i < 0) throw new Error(`no ${needle}`);
  const before = code.slice(0, i).split("\n");
  return `${file}:${before.length}:${before.at(-1)!.length + 1}`;
}
type Drawn = NonNullable<Parameters<typeof copyJsxElements>[1]["drawn"]>;
const copy = async (file: string, needle: string, drawn?: Drawn[number], n = 0) =>
  copyJsxElements(root, { srcs: [await src(file, needle, n)], ...(drawn ? { drawn: [drawn] } : {}) });
const paste = async (clip: Clip, file: string, needle: string, hints?: PasteHints, n = 0) =>
  pasteJsxElements(root, { target: await src(file, needle, n), clip, ...(hints ? { hints } : {}) });
/** Each answered place really is where that element starts. */
async function starts(r: { srcs: string[]; tags: string[] }) {
  for (const [i, s] of r.srcs.entries()) {
    const [f, l, c] = s.split(":");
    expect((await read(f!)).split("\n")[Number(l) - 1]!.slice(Number(c) - 1)).toMatch(new RegExp(`^<${r.tags[i]}\\b`));
  }
}

const HEAD = `import { Badge } from "./Badge";

export function Head() {
  return (
    <header className="head">
      <h1>Plans</h1>
      <Badge tone="new">New</Badge>
    </header>
  );
}
`;

describe("where a paste goes", () => {
  it("after the copied one, again and again: a row of badges", async () => {
    await project({ "src/Head.tsx": HEAD });
    const clip = await copy("src/Head.tsx", "<Badge");
    const r = await paste(clip, "src/Head.tsx", "<Badge");
    await starts(r);
    expect(r.srcs).toEqual(["src/Head.tsx:8:7"]);
    expect(pasteStepPrompt(r)).toBe("Pasted <Badge> after <Badge>");
    await pasteJsxElements(root, { target: r.srcs[0]!, clip });
    const one = `      <Badge tone="new">New</Badge>\n`;
    expect(await read("src/Head.tsx")).toBe(HEAD.replace(one, one.repeat(3)));
  });

  it("keeps badges in a line of text apart with a space", async () => {
    await project({ "src/Head.tsx": HEAD });
    const clip = await copy("src/Head.tsx", "<Badge");
    const r = await paste(clip, "src/Head.tsx", "<Badge", { inline: true });
    await starts(r);
    const again = await pasteJsxElements(root, { target: r.srcs[0]!, clip, hints: { inline: true } });
    await starts(again);
    const one = `      <Badge tone="new">New</Badge>`;
    expect(await read("src/Head.tsx")).toBe(HEAD.replace(one, `${one}{" "}\n${one}{" "}\n${one}`));
    // Between two that have the space already, it is kept on both sides.
    await paste(clip, "src/Head.tsx", "<Badge", { inline: true });
    expect(await read("src/Head.tsx")).toBe(HEAD.replace(one, `${one}{" "}\n${one}{" "}\n${one}{" "}\n${one}`));
  });

  it("at the end of a box that is selected, and after what holds nothing", async () => {
    await project({ "src/Head.tsx": HEAD });
    const clip = await copy("src/Head.tsx", "<h1");
    const r = await paste(clip, "src/Head.tsx", "<header");
    await starts(r);
    expect(r.where).toBe("inside");
    expect(await read("src/Head.tsx")).toContain(`New</Badge>\n      <h1>Plans</h1>\n    </header>`);
    const badge = await copy("src/Head.tsx", "<Badge");
    expect((await paste(badge, "src/Head.tsx", "<h1")).where).toBe("after");
    // A button holds an icon, but nothing is pasted into it.
    await writeFile(join(root, "src/A.tsx"), `export const A = () => <div><button><i /> Go</button></div>;\n`);
    expect((await paste(badge, "src/A.tsx", "<button", { leaf: true })).where).toBe("after");
    expect(await read("src/A.tsx")).toContain(`<div><button><i /> Go</button><Badge tone="new">New</Badge></div>`);
  });

  it("into an empty box, a copied box after itself, and a table cell beside a cell", async () => {
    const code = `export const A = () => (\n  <main>\n    <div className="a" />\n    <div className="b">\n      <p>x</p>\n    </div>\n    <table><tbody><tr><td><b>1</b></td></tr></tbody></table>\n  </main>\n);\n`;
    await project({ "src/A.tsx": code });
    const b = await copy("src/A.tsx", `<div className="b"`);
    const same = await paste(b, "src/A.tsx", `<div className="b"`);
    expect(same.where).toBe("after");
    await starts(same);
    await paste(b, "src/A.tsx", `<div className="a"`);
    await paste(await copy("src/A.tsx", "<td>"), "src/A.tsx", "<td>");
    const after = await read("src/A.tsx");
    const box = `    <div className="b">\n      <p>x</p>\n    </div>\n`;
    expect(after).toContain(box + box);
    expect(after).toContain(`    <div className="a"><div className="b">\n        <p>x</p>\n      </div></div>`);
    expect(after).toContain(`<tr><td><b>1</b></td><td><b>1</b></td></tr>`);
  });

  it("beside an element that is a prop or all a component returns, in a fragment", async () => {
    await project({
      "src/Badge.tsx": "export const Badge = () => null;\n",
      "src/A.tsx": `import { Badge } from "./Badge";\nexport const A = () => <Head actions={<Badge />} />;\nexport const B = () => (\n  <Badge />\n);\n`,
    });
    const clip = await copy("src/A.tsx", "<Badge");
    await starts(await paste(clip, "src/A.tsx", "<Badge"));
    await starts(await paste(clip, "src/A.tsx", "<Badge", undefined, 2));
    expect(await read("src/A.tsx")).toBe(
      `import { Badge } from "./Badge";\nexport const A = () => <Head actions={<><Badge /><Badge /></>} />;\nexport const B = () => (\n  <>\n  <Badge />\n  <Badge />\n  </>\n);\n`,
    );
  });

  it("after a condition, not in it", async () => {
    await project({ "src/A.tsx": `export const A = ({ on }) => (\n  <p>\n    {on && <b>x</b>}\n    <i>y</i>\n  </p>\n);\n` });
    const r = await paste(await copy("src/A.tsx", "<i>"), "src/A.tsx", "<b>");
    expect(r.afterList).toBe(false);
    expect(await read("src/A.tsx")).toContain(`    {on && <b>x</b>}\n    <i>y</i>\n    <i>y</i>\n`);
  });

  it("several, in the order they stood", async () => {
    await project({ "src/Head.tsx": HEAD });
    const clip = await copyJsxElements(root, { srcs: [await src("src/Head.tsx", "<Badge"), await src("src/Head.tsx", "<h1")] });
    const r = await paste(clip, "src/Head.tsx", "<header");
    expect(r.tags).toEqual(["h1", "Badge"]);
    await starts(r);
    expect(pasteStepPrompt(r)).toBe("Pasted 2 elements in <header>");
    expect(await read("src/Head.tsx")).toContain(
      `      <h1>Plans</h1>\n      <Badge tone="new">New</Badge>\n      <h1>Plans</h1>\n      <Badge tone="new">New</Badge>\n    </header>`,
    );
  });

  it("with Windows line endings and tabs", async () => {
    await project({ "src/A.tsx": `export const A = () => (\r\n\t<main>\r\n\t\t<div>\r\n\t\t\t<p>x</p>\r\n\t\t</div>\r\n\t</main>\r\n);\r\n` });
    await paste(await copy("src/A.tsx", "<div"), "src/A.tsx", "<div");
    const code = await read("src/A.tsx");
    const box = `\t\t<div>\r\n\t\t\t<p>x</p>\r\n\t\t</div>\r\n`;
    expect(code).toContain(box + box);
    expect(code.replace(/\r\n/g, "")).not.toContain("\n");
  });
});

const LIST = `import { Badge } from "./Badge";

export function List({ rows, remove }) {
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.id}>
          <Badge tone={row.tone} onClick={() => remove(row.id)}>
            {row.name}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
`;
const BADGE = [
  { name: "span", props: { className: "badge", children: ["Paid"] } },
  { name: "Badge", props: { tone: "good", onClick: { $fn: true }, children: ["Paid"] } },
];

describe("what a copy means somewhere else", () => {
  it("in its own item it stays linked, in every item", async () => {
    await project({ "src/List.tsx": LIST });
    const r = await paste(await copy("src/List.tsx", "<Badge", BADGE), "src/List.tsx", "<Badge");
    expect([r.still, r.repeats, r.lost]).toEqual([false, true, []]);
    const badge = `          <Badge tone={row.tone} onClick={() => remove(row.id)}>\n            {row.name}\n          </Badge>\n`;
    expect(await read("src/List.tsx")).toBe(LIST.replace(badge, badge + badge));
  });

  it("outside the list it keeps what it showed", async () => {
    await project({ "src/List.tsx": LIST });
    const r = await paste(await copy("src/List.tsx", "<Badge", BADGE), "src/List.tsx", "<ul");
    expect([r.still, r.repeats, r.lost]).toEqual([true, false, ["onClick"]]);
    await starts(r);
    expect(pasteMessage(r)).toBe("Pasted Badge. It keeps the words you copied and won't change with your data. What a click did wasn't copied.");
    expect(await read("src/List.tsx")).toContain(`      ))}\n      <Badge tone="good">\n        Paid\n      </Badge>\n    </ul>`);
  });

  it("an item copied and pasted goes after the list, its elements and all", async () => {
    await project({ "src/List.tsx": LIST });
    const li = [{ name: "li", props: { children: [{ $el: BADGE[1]!.props }] } }];
    const r = await paste(await copy("src/List.tsx", "<li", li), "src/List.tsx", "<li");
    expect(r.afterList).toBe(true);
    expect(pasteStepPrompt(r)).toBe("Pasted <li> after the list of <li>");
    expect(await read("src/List.tsx")).toContain(
      `      ))}\n      <li>\n        <Badge tone="good">\n          Paid\n        </Badge>\n      </li>\n    </ul>`,
    );
  });

  it("a card of a list, pasted while it is still picked, goes beside the cards and not into them", async () => {
    await project({
      "src/A.tsx": `export const A = ({ plans }) => (\n  <div>\n    {plans.map((p) => (\n      <article className="card" key={p.id}>\n        <h2>{p.name}</h2>\n      </article>\n    ))}\n  </div>\n);\n`,
    });
    const drawn = [{ name: "article", props: { className: "card", children: [{ $el: { children: ["Team"] } }] } }];
    const r = await paste(await copy("src/A.tsx", "<article", drawn), "src/A.tsx", "<article");
    expect([r.where, r.afterList, r.still]).toEqual(["after", true, true]);
    expect(await read("src/A.tsx")).toContain(`    ))}\n    <article className="card">\n      <h2>Team</h2>\n    </article>\n  </div>`);
  });

  it("a whole list becomes the rows it showed", async () => {
    await project({ "src/List.tsx": LIST, "src/B.tsx": `export const B = () => (\n  <main>\n    <p>x</p>\n  </main>\n);\n` });
    const row = (words: string, tone: string) => ({ $el: { children: [{ $el: { tone, onClick: { $fn: true }, children: [words] } }] } });
    const ul = [{ name: "ul", props: { children: [[row("Paid", "good"), row("Due {1}", "bad")]] } }];
    const r = await paste(await copy("src/List.tsx", "<ul", ul), "src/B.tsx", "<main");
    expect(r.still).toBe(true);
    const code = await read("src/B.tsx");
    expect(code).toContain(`import { Badge } from "./Badge";`);
    expect(code).toContain(
      `    <ul>\n      <li>\n        <Badge tone="good">\n          Paid\n        </Badge>\n      </li>\n      <li>\n        <Badge tone="bad">\n          {"Due {1}"}\n        </Badge>\n      </li>\n    </ul>\n  </main>`,
    );
  });

  it("says so when what it showed isn't known, and writes nothing", async () => {
    await project({ "src/List.tsx": LIST });
    await expect(paste(await copy("src/List.tsx", "<Badge"), "src/List.tsx", "<ul")).rejects.toThrow("needs row, remove from the component it was copied in");
    expect(await read("src/List.tsx")).toBe(LIST);
    const page = `export async function P() {\n  return <main><p>{await words()}</p></main>;\n}\n`;
    await writeFile(join(root, "src/P.tsx"), page);
    await expect(copy("src/P.tsx", "<p")).rejects.toThrow("can't be copied");
  });

  it("a condition's element, a mixed text, a style and a missing value", async () => {
    await project({
      "src/A.tsx": `export function A({ n, big, icon }) {\n  return <div><p className={big ? "l" : "s"} title={n.t} style={{ width: n.w }}>{icon && <i title={n.t} />}Total {n.v} of 9</p><hr /></div>;\n}\nexport const B = () => <section><hr /></section>;\n`,
    });
    const p = [{ name: "p", props: { className: "l", title: null, style: { width: 5 }, children: [{ $el: { title: 'a "b"' } }, "Total ", 3, " of 9"] } }];
    await paste(await copy("src/A.tsx", "<p", p), "src/A.tsx", "<section");
    expect(await read("src/A.tsx")).toContain(`<hr /><p className="l" style={{"width":5}}><i title={"a \\"b\\""} />Total 3 of 9</p></section>`);
  });

  it("the same name in another component is not the same thing", async () => {
    await project({ "src/A.tsx": `export const A = ({ title }) => <div><b>{title}</b></div>;\nexport const B = ({ title }) => <div><i>{title}</i></div>;\n` });
    const clip = await copy("src/A.tsx", "<b>", [{ name: "b", props: { children: ["Hi"] } }]);
    expect((await paste(clip, "src/A.tsx", "<b>")).still).toBe(false);
    expect((await paste(clip, "src/A.tsx", "<i>")).still).toBe(true);
    expect(await read("src/A.tsx")).toContain(`<i>{title}</i><b>Hi</b>`);
  });
});

describe("what a copy needs in another file", () => {
  const B = `import { Head } from "../Head";\n\nexport const B = () => (\n  <main>\n    <Head />\n  </main>\n);\n`;

  it("brings its imports, however they are written", async () => {
    await project({
      "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
      "src/Badge.tsx": "export const Badge = () => null;\n",
      "src/a.css": ".tag { color: red }\n",
      "src/b.css": ".other { color: red }\n",
      "src/pages/B.tsx": B,
      "src/A.tsx": `import "./a.css";\nimport "./b.css";\nimport Pill, { Dot as Point } from "@/Pill";\nimport * as Card from "pkg/card";\nimport { Badge } from "./Badge";\nimport s from "./x.module.css";\nexport const SIZE = 3;\nexport const A = () => <div><Badge className={s.x}><Pill /><Point /><Card.Root size={SIZE} className="tag" /></Badge></div>;\n`,
    });
    await paste(await copy("src/A.tsx", "<Badge"), "src/pages/B.tsx", "<Head");
    const code = await read("src/pages/B.tsx");
    for (const line of [
      `import { Badge } from "../Badge";`,
      `import Pill from "@/Pill";`,
      `import { Dot as Point } from "@/Pill";`,
      `import * as Card from "pkg/card";`,
      `import s from "../x.module.css";`,
      `import { SIZE } from "../A";`,
      `import "../a.css";`,
    ])
      expect(code).toContain(`${line}\n`);
    expect(code).not.toContain("b.css");
  });

  it("uses the import that is there, and refuses another thing of the same name", async () => {
    await project({
      "src/ui/index.ts": `export * from "./Badge";\n`,
      "src/ui/Badge.tsx": "export const Badge = () => null;\n",
      "src/A.tsx": `import { Badge } from "./ui/Badge";\nexport const A = () => <div><Badge /></div>;\n`,
      "src/B.tsx": `import { Badge } from "./ui";\nexport const B = () => <div><Badge /></div>;\n`,
      "src/C.tsx": `import { Badge } from "other";\nexport const C = () => <div><Badge /></div>;\n`,
    });
    const clip = await copy("src/A.tsx", "<Badge");
    await paste(clip, "src/B.tsx", "<Badge");
    expect(await read("src/B.tsx")).toBe(`import { Badge } from "./ui";\nexport const B = () => <div><Badge /><Badge /></div>;\n`);
    await expect(paste(clip, "src/C.tsx", "<Badge")).rejects.toThrow("C.tsx already has another Badge");
  });

  it("refuses what only the copied one's file has, and a copy from another project", async () => {
    await project({
      "src/A.tsx": `const Dot = () => null;\nexport const A = () => <div><Dot /></div>;\n`,
      "src/B.tsx": `export const B = () => <div><i /></div>;\n`,
    });
    const clip = await copy("src/A.tsx", "<Dot");
    await expect(paste(clip, "src/B.tsx", "<i")).rejects.toThrow("which only A.tsx has");
    clip.items[0]!.file = "src/Gone.tsx";
    await expect(paste(clip, "src/B.tsx", "<i")).rejects.toThrow("another project");
    clip.items[0]!.jsx = "<i />); alert(1";
    await expect(paste(clip, "src/B.tsx", "<i")).rejects.toThrow("Copy it again");
  });
});
