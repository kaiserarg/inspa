// One change to several elements: written from the bottom of each file up, each place followed through the edits before
// it, one refusal left out, and everything put back when something else goes wrong.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { editRequests, makeSelectionToken, newEditRequest, noteRuntimeSession, tokensAfter } from "../source-resolve.js";
import { detectTailwind } from "../tailwind/theme.js";
import { carryOffset, editSeveral, type SeveralEdit } from "./several.js";

let root: string;
const put = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
};
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const run = (edits: SeveralEdit[]) => editSeveral(root, edits, { tokens: () => [], tailwind: () => detectTailwind(root)?.theme ?? null });

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "inspa-several-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const PAGE = `import { Badge } from "./Badge";

export function Page() {
  return (
    <div>
      <Badge>Paid</Badge><Badge tone="red">Late</Badge>
      <Badge className="mt-2">Draft</Badge>
    </div>
  );
}
`;
const BADGE = `export function Badge({ className = "", ...rest }) {
  return <span className={["badge", className].join(" ")} {...rest} />;
}
`;

describe("in a project with Tailwind", () => {
  const TW_BADGE = `import { cn } from "./cn";\nexport function Badge({ className, ...rest }) {\n  return <span className={cn("p-2", className)} {...rest} />;\n}\n`;
  const DEF = "src/Badge.tsx:3:10";
  const at = (src: string, value = "#ff0000"): SeveralEdit => ({
    kind: "tailwind",
    src,
    definition: DEF,
    changes: [{ prop: "background-color", value }],
  });
  beforeEach(() => {
    put("package.json", `{"dependencies":{"tailwindcss":"^4.0.0"}}`);
    put("src/index.css", `@import "tailwindcss";\n`);
    put("src/Page.tsx", PAGE);
    put("src/Badge.tsx", TW_BADGE);
  });

  it("each use gets the class, two on one line too, whatever the order they were picked in", async () => {
    const r = await run([at("src/Page.tsx:6:7"), at("src/Page.tsx:7:7"), at("src/Page.tsx:6:26")]);
    expect(r.refused).toEqual([]);
    expect(r.files).toEqual(["src/Page.tsx"]);
    expect(r.summaries).toHaveLength(3);
    expect(read("src/Page.tsx")).toContain(
      `      <Badge className="bg-[#ff0000]">Paid</Badge><Badge className="bg-[#ff0000]" tone="red">Late</Badge>\n      <Badge className="mt-2 bg-[#ff0000]">Draft</Badge>\n`,
    );
    expect(read("src/Badge.tsx")).toBe(TW_BADGE);
  });

  it("leaves out the one it can't write and says which", async () => {
    put("src/Old.tsx", `export class Old extends React.Component {\n  render() {\n    return <span className="p-2">Old</span>;\n  }\n}\n`);
    put("src/Page.tsx", PAGE.replace(`<Badge className="mt-2">Draft</Badge>`, "<Old />"));
    const r = await run([{ ...at("src/Page.tsx:7:7"), definition: "src/Old.tsx:3:12" } as SeveralEdit, at("src/Page.tsx:6:7")]);
    expect(r.refused).toMatchObject([{ index: 0, reason: "no-classname" }]);
    expect(read("src/Page.tsx")).toContain(`<Badge className="bg-[#ff0000]">Paid</Badge>`);
  });

  it("what is there already is no refusal, and nothing is written", async () => {
    put("src/Page.tsx", PAGE.replace("mt-2", "bg-[#ff0000]"));
    const r = await run([at("src/Page.tsx:7:7")]);
    expect(r).toMatchObject({ files: [], summaries: [], refused: [] });
  });

  it("proven places stay proven through the edits before them, and the page is told the new proof of each", async () => {
    const done = noteRuntimeSession(root);
    try {
      const token = (file: string, line: number, column: number) => makeSelectionToken(`${file}:${line}:${column}`, read(file), line, column)!;
      const def = token("src/Badge.tsx", 3, 10);
      const edits = [token("src/Page.tsx", 6, 7), token("src/Page.tsx", 7, 7)].map((src) => ({ ...at(src), definition: def }) as SeveralEdit);
      const context = newEditRequest();
      const r = await editRequests.run(context, () => run(edits));
      expect(r.refused).toEqual([]);
      const after = tokensAfter(context);
      expect(after["src/Page.tsx:7:7"]).toBe(token("src/Page.tsx", 7, 7));
      expect(after["src/Page.tsx:6:7"]).toBe(token("src/Page.tsx", 6, 7));
      // One from before that: refused, and nothing is written.
      const now = read("src/Page.tsx");
      await expect(run([edits[1]!, { ...at(after["src/Page.tsx:6:7"]!, "#00ff00"), definition: def } as SeveralEdit])).rejects.toThrow(/caught up/);
      expect(read("src/Page.tsx")).toBe(now);
    } finally {
      done();
    }
  });
});

describe("in a project with stylesheets", () => {
  beforeEach(() => {
    put("package.json", "{}");
    put("src/Page.tsx", PAGE.replace("mt-2", "draft"));
    put("src/Badge.tsx", `import "./Badge.css";\n${BADGE}`);
    put("src/Badge.css", ".badge {\n  padding: 4px;\n}\n");
  });

  it("each use gets a rule of its own; the component's stays", async () => {
    const style = (usage: string): SeveralEdit => ({
      kind: "style",
      src: "src/Badge.tsx:3:10",
      usage,
      only: true,
      changes: [{ prop: "width", value: "90px", from: "40px" }],
    });
    const r = await run([style("src/Page.tsx:6:7"), style("src/Page.tsx:6:26")]);
    expect(r.refused).toEqual([]);
    expect([...r.files].sort()).toEqual(["src/Badge.css", "src/Page.tsx"]);
    expect(read("src/Page.tsx")).toMatch(/<Badge className="[\w-]+">Paid<\/Badge><Badge className="[\w-]+" tone="red">Late/);
    expect(read("src/Badge.css").startsWith(".badge {\n  padding: 4px;\n}\n")).toBe(true);
    expect(read("src/Badge.css").match(/width: 90px/g)).toHaveLength(2);
  });

  it("a prop on several uses", async () => {
    const prop = (src: string, expected: string | null): SeveralEdit => ({
      kind: "prop",
      src,
      name: "tone",
      value: { kind: "string", value: "green" },
      expect: expected,
    });
    const r = await run([prop("src/Page.tsx:6:7", null), prop("src/Page.tsx:6:26", "red"), prop("src/Page.tsx:7:7", "red")]);
    expect(r.refused).toMatchObject([{ index: 2, reason: "stale" }]);
    expect(read("src/Page.tsx").match(/tone="green"/g)).toHaveLength(2);
  });
});

it("a place is followed past what changed before it, and lost inside it", () => {
  expect(carryOffset("abc def", "abXXc def", 1)).toBe(1);
  expect(carryOffset("abc def", "abXXc def", 4)).toBe(6);
  expect(carryOffset("abc def", "aZZZ def", 2)).toBeNull();
});

describe("two instances of a component that takes no class yet", () => {
  const CARD = `export function Card({ title }: { title: string }) {\n  return (\n    <section>\n      <h2 className="text-lg">{title}</h2>\n    </section>\n  );\n}\n`;
  const USES = `import { Card } from "./Card";\n\nexport function Page() {\n  return (\n    <main>\n      <Card title="One" />\n      <Card title="Two" />\n      <Card title="Three" />\n    </main>\n  );\n}\n`;
  it.each([
    ["on several lines", CARD, "src/Card.tsx:4:7"],
    ["on one line", `export function Card({ title }: { title: string }) { return <h2 className="text-lg">{title}</h2>; }\n`, "src/Card.tsx:1:61"],
  ])("both get their own, and the third stays: %s", async (_, card, src) => {
    put("package.json", `{"dependencies":{"tailwindcss":"^4.0.0"}}`);
    put("src/index.css", `@import "tailwindcss";\n`);
    put("src/Card.tsx", card);
    put("src/Page.tsx", USES);
    const at = (use: string): SeveralEdit => ({ kind: "tailwind", src: use, definition: src, sites: [use], changes: [{ prop: "color", value: "#ff0000" }] });
    const r = await run([at("src/Page.tsx:6:7"), at("src/Page.tsx:7:7")]);
    expect(r.refused).toEqual([]);
    const page = read("src/Page.tsx");
    expect(page.match(/text-\[#ff0000\]/g)).toHaveLength(2);
    expect(page).toContain(`<Card title="Three" />`);
    expect(read("src/Card.tsx")).toContain("text-lg");
  });

  it("an element of a page, which is used once, is changed where it is written", async () => {
    put("package.json", `{"dependencies":{"tailwindcss":"^4.0.0"}}`);
    put("src/index.css", `@import "tailwindcss";\n`);
    put("src/App.tsx", `import { Page } from "./Page";\nexport const App = () => <Page />;\n`);
    put("src/Page.tsx", `export function Page() {\n  return (\n    <main>\n      <h1 className="text-lg">One</h1>\n      <p>Two</p>\n    </main>\n  );\n}\n`);
    const use = "src/App.tsx:2:26";
    const at = (definition: string): SeveralEdit => ({ kind: "tailwind", src: use, definition, sites: [use], changes: [{ prop: "color", value: "#ff0000" }] });
    const r = await run([at("src/Page.tsx:4:7"), at("src/Page.tsx:5:7")]);
    expect(r.files).toEqual(["src/Page.tsx"]);
    expect(read("src/Page.tsx")).toContain(`<h1 className="text-lg text-[#ff0000]">One</h1>\n      <p className="text-[#ff0000]">Two</p>`);
  });
});
