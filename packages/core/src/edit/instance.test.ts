import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { themeDeclarations, themeFrom } from "../tailwind/theme.js";
import { instanceInfo, resetInstance } from "./instance.js";
import { editStyleRule } from "./own-class.js";
import { editTailwindClasses } from "./tailwind.js";

const theme = themeFrom(themeDeclarations("@theme { --spacing: 0.25rem; --color-blue-600: #2563eb; --color-red-500: #ef4444; }"), 4);

const roots: string[] = [];
afterEach(async () => {
  for (const r of roots.splice(0)) await rm(r, { recursive: true, force: true });
});

async function project(files: Record<string, string>, merge = false): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "inspa-instance-"));
  roots.push(root);
  const all = { "package.json": "{}", ...(merge ? { "node_modules/tailwind-merge/package.json": "{}" } : {}), ...files };
  for (const [rel, text] of Object.entries(all)) {
    await mkdir(dirname(join(root, rel)), { recursive: true });
    await writeFile(join(root, rel), text);
  }
  return root;
}
const read = (root: string, rel: string) => readFile(join(root, rel), "utf8");
/** `file:line:col` of the first (or `n`th) `<what` in a file. */
async function at(root: string, rel: string, what: string, n = 0): Promise<string> {
  const text = await read(root, rel);
  let i = -1;
  for (let k = 0; k <= n; k++) i = text.indexOf(what, i + 1);
  const head = text.slice(0, i);
  return `${rel}:${head.split("\n").length}:${i - head.lastIndexOf("\n")}`;
}

const STAT = `interface StatCardProps {
  title: string;
  value: string;
}

export function StatCard({ title, value }: StatCardProps) {
  return (
    <div className="rounded p-4">
      <h3 className="text-sm md:text-base">{title}</h3>
      <p>{value}</p>
    </div>
  );
}
`;
const PAGE = `import { StatCard } from "./StatCard";

export default function Page() {
  return (
    <main>
      <StatCard title="Orders" value="1" />
      <StatCard title="Sales" value="2" />
    </main>
  );
}
`;

describe("one use of a Tailwind component", () => {
  it("an element deep in a component that takes no class: the use gets a prop for it, the others stay", async () => {
    const root = await project({ "src/StatCard.tsx": STAT, "src/Page.tsx": PAGE });
    const site = await at(root, "src/Page.tsx", "<StatCard");
    const size = async (value: string) =>
      editTailwindClasses(root, [{ src: site, definition: await at(root, "src/StatCard.tsx", "<h3"), changes: [{ prop: "font-size", value }] }], theme);
    const { files } = await size("20px");
    expect(files.sort()).toEqual(["src/Page.tsx", "src/StatCard.tsx"]);
    const card = await read(root, "src/StatCard.tsx");
    expect(card).toContain("export function StatCard({ title, value, titleClassName }: StatCardProps)");
    expect(card).toContain("  value: string;\n  titleClassName?: string;\n}");
    expect(card).toContain('<h3 className={`text-sm md:text-base ${titleClassName ?? ""}`}>');
    // The component's own class would win by the order of the stylesheet, at every size it has one for.
    expect(await read(root, "src/Page.tsx")).toBe(PAGE.replace("<StatCard title", '<StatCard titleClassName="text-[20px]! md:text-[20px]!" title'));
    // The next change is the use's alone.
    await size("22px");
    expect(await read(root, "src/StatCard.tsx")).toBe(card);
    expect(await read(root, "src/Page.tsx")).toBe(PAGE.replace("<StatCard title", '<StatCard titleClassName="text-[22px]! md:text-[22px]!" title'));
  });

  it("with tailwind-merge the plain class wins, beside the component's", async () => {
    const root = await project(
      {
        "src/Badge.tsx":
          'export const Badge = ({ className, children }: { className?: string; children: string }) => (\n  <span className={cn("px-2 text-xs", className)}>{children}</span>\n);\n',
        "src/Page.tsx": "export const Page = () => <div><Badge>New</Badge><Badge>Old</Badge></div>;\n",
      },
      true,
    );
    const src = await at(root, "src/Badge.tsx", "<span");
    const site = await at(root, "src/Page.tsx", "<Badge", 1);
    await editTailwindClasses(root, [{ src: site, definition: src, changes: [{ prop: "font-size", value: "20px" }] }], theme);
    expect(await read(root, "src/Page.tsx")).toBe('export const Page = () => <div><Badge>New</Badge><Badge className="text-[20px]">Old</Badge></div>;\n');
  });

  it("a component used inside one that several places use: the way goes on to the place that was picked", async () => {
    const root = await project({
      "src/StatCard.tsx": STAT,
      "src/Row.tsx": 'import { StatCard } from "./StatCard";\nexport function Row() {\n  return <section><StatCard title="Orders" value="1" /></section>;\n}\n',
      "src/Page.tsx": 'import { Row } from "./Row";\nexport default function Page() {\n  return <main><Row /><Row /></main>;\n}\n',
    });
    const src = await at(root, "src/StatCard.tsx", "<h3");
    const sites = [await at(root, "src/Row.tsx", "<StatCard"), await at(root, "src/Page.tsx", "<Row", 1)];
    await editTailwindClasses(root, [{ src: sites[0]!, definition: src, sites, changes: [{ prop: "font-size", value: "20px" }] }], theme);
    const page = await read(root, "src/Page.tsx");
    expect(page).toMatch(/<Row \/><Row \w+ClassName="text-\[20px\]! md:text-\[20px\]!" \/>/);
    const prop = /<Row (\w+)=/.exec(page)![1]!;
    expect(await read(root, "src/Row.tsx")).toContain(`titleClassName={${prop}}`);
    const info = await instanceInfo(root, await at(root, "src/StatCard.tsx", "<h3"), sites, theme);
    expect(info).toMatchObject({ component: "StatCard", overrides: ["font-size"], list: false });
  });

  it("reads what a use sets for itself, and gives one back or all of them", async () => {
    const root = await project({ "src/StatCard.tsx": STAT, "src/Page.tsx": PAGE });
    const src = await at(root, "src/StatCard.tsx", "<h3");
    const site = await at(root, "src/Page.tsx", "<StatCard");
    await editTailwindClasses(
      root,
      [
        {
          src: site,
          definition: src,
          changes: [
            { prop: "font-size", value: "20px" },
            { prop: "color", value: "#123456" },
          ],
        },
      ],
      theme,
    );
    const now = await at(root, "src/StatCard.tsx", "<h3");
    expect((await instanceInfo(root, now, [site], theme))!.overrides).toEqual(["color", "font-size"]);
    expect((await instanceInfo(root, now, [await at(root, "src/Page.tsx", "<StatCard", 1)], theme))!.overrides).toEqual([]);
    const one = (await resetInstance(root, now, [site], ["color"], theme))!;
    expect(one.files).toHaveLength(1);
    expect(one.files[0]!.after).toContain('titleClassName="text-[20px]! md:text-[20px]!"');
    const all = (await resetInstance(root, now, [site], [], theme))!;
    expect(all.files[0]!.after).toBe(PAGE);
    expect(await resetInstance(root, now, [await at(root, "src/Page.tsx", "<StatCard", 1)], [], theme)).toBeNull();
  });

  it("one use written for a whole list says so", async () => {
    const root = await project({
      "src/StatCard.tsx": STAT,
      "src/Page.tsx":
        'export default function Page() {\n  return <main>{rows.map((r) => <StatCard key={r} title={r} value="" />)}<StatCard title="" value="" /></main>;\n}\n',
    });
    const src = await at(root, "src/StatCard.tsx", "<h3");
    expect(await instanceInfo(root, src, [await at(root, "src/Page.tsx", "<StatCard")], theme)).toMatchObject({ places: 2, list: true });
    expect(await instanceInfo(root, src, [await at(root, "src/Page.tsx", "<StatCard", 1)], theme)).toMatchObject({ list: false });
  });
});

describe("one use of a component styled by CSS or inline", () => {
  const CSS = ".title {\n  font-size: 14px;\n}\n";
  const card = 'export function Card({ title }) {\n  return <div className="card"><h3 className="title">{title}</h3></div>;\n}\n';
  const page = 'import "./app.css";\nexport default function Page() {\n  return <main><Card title="A" /><Card title="B" /></main>;\n}\n';

  it("no class can reach it: the use gives it a style, and takes it back", async () => {
    const root = await project({ "src/app.css": CSS, "src/Card.jsx": card, "src/Page.jsx": page });
    const usage = await at(root, "src/Page.jsx", "<Card");
    const set = async (value: string, from: string) =>
      editStyleRule(root, { src: await at(root, "src/Card.jsx", "<h3"), usage, only: true, changes: [{ prop: "font-size", value, from }] }, []);
    await set("20px", "14px");
    await set("22px", "20px");
    expect(await read(root, "src/app.css")).toBe(CSS);
    expect(await read(root, "src/Card.jsx")).toBe(card.replace("{ title }", "{ title, titleStyle }").replace("<h3 ", "<h3 style={titleStyle} "));
    expect(await read(root, "src/Page.jsx")).toBe(page.replace('<Card title="A"', '<Card titleStyle={{ fontSize: "22px" }} title="A"'));
    const now = await at(root, "src/Card.jsx", "<h3");
    expect((await instanceInfo(root, now, [usage], null))!.overrides).toEqual(["font-size"]);
    expect((await resetInstance(root, now, [usage], ["font-size"], null))!.files[0]!.after).toBe(page);
  });

  it("the component's own value changes with no agent after one use has its own", async () => {
    const own = async (files: Record<string, string>) => {
      const root = await project(files);
      const src = async () => at(root, "src/Card.jsx", "<h3");
      const usage = await at(root, "src/Page.jsx", "<Card");
      await editStyleRule(root, { src: await src(), usage, only: true, changes: [{ prop: "font-size", value: "31px", from: "14px" }] }, []);
      await editStyleRule(root, { src: await src(), use: usage, changes: [{ prop: "font-size", value: "22px", from: "31px" }] }, []);
      expect(await read(root, "src/Page.jsx")).toContain('<Card titleStyle={{ fontSize: "31px" }} title="A"');
      return root;
    };
    const css = await own({ "src/app.css": CSS, "src/Card.jsx": card, "src/Page.jsx": page });
    expect(await read(css, "src/app.css")).toBe(CSS.replace("14px", "22px"));
    const styled = "export function Card({ title }) {\n  return <div style={{ padding: 4 }}><h3 style={{ fontSize: 14 }}>{title}</h3></div>;\n}\n";
    const inline = await own({ "src/Card.jsx": styled, "src/Page.jsx": page.replace('import "./app.css";\n', "") });
    expect(await read(inline, "src/Card.jsx")).toContain("<h3 style={{ fontSize: 22, ...titleStyle }}>");
    const bare = await own({ "src/Card.jsx": styled.replace(" style={{ fontSize: 14 }}", ""), "src/Page.jsx": page.replace('import "./app.css";\n', "") });
    expect(await read(bare, "src/Card.jsx")).toContain('<h3 style={{ fontSize: "22px", ...titleStyle }}>');
  });

  it("a component that hands its class on: the use's own rule goes again with a reset", async () => {
    const root = await project({
      "src/app.css": ".btn {\n  color: red;\n}\n",
      "src/Button.jsx":
        'export function Button({ className, children }) {\n  const classes = ["btn", className].filter(Boolean).join(" ");\n  return <button className={classes}>{children}</button>;\n}\n',
      "src/Page.jsx": 'import "./app.css";\nexport default function Page() {\n  return <main><Button>Save</Button><Button>Send</Button></main>;\n}\n',
    });
    const src = await at(root, "src/Button.jsx", "<button");
    const usage = await at(root, "src/Page.jsx", "<Button");
    await editStyleRule(root, { src, usage, only: true, changes: [{ prop: "color", value: "blue", from: "rgb(255, 0, 0)" }] }, []);
    expect(await read(root, "src/app.css")).toContain(".btn.button-save {\n  color: blue;\n}");
    expect((await instanceInfo(root, src, [usage], null))!.overrides).toEqual(["color"]);
    const reset = (await resetInstance(root, src, [usage], [], null))!;
    expect(reset.files.map((f) => [f.file, f.after])).toEqual([["src/app.css", ".btn {\n  color: red;\n}\n"]]);
  });
});

describe("the component itself, where its classes are put together in code", () => {
  const button = `const buttonVariants = cva("rounded text-sm", {
  variants: { variant: { solid: "bg-red-500", outline: "border p-2" } },
  defaultVariants: { variant: "solid" },
});
export function Button({ variant, className, ...props }) {
  return <button className={cn(buttonVariants({ variant, className }))} {...props} />;
}
`;
  const page = 'export default function Page() {\n  return <main><Button>A</Button><Button variant="outline">B</Button></main>;\n}\n';

  it("changes the variant the picked use has, or what every variant shares", async () => {
    const root = await project({ "src/Button.jsx": button, "src/Page.jsx": page }, true);
    const set = async (use: number, prop: string, value: string) =>
      editTailwindClasses(
        root,
        [{ src: await at(root, "src/Button.jsx", "<button"), use: await at(root, "src/Page.jsx", "<Button", use), changes: [{ prop, value }] }],
        theme,
      );
    await set(1, "padding", "24px");
    await set(0, "background-color", "#2563eb");
    await set(0, "font-size", "20px");
    expect(await read(root, "src/Button.jsx")).toBe(button.replace("p-2", "p-6").replace("bg-red-500", "bg-blue-600").replace("text-sm", "text-[20px]"));
  });

  it("finds the class inside twMerge(clsx()) and in a template", async () => {
    const root = await project({
      "src/A.jsx": 'export const A = ({ className }) => <b className={twMerge(clsx("rounded p-2", className))} />;\n',
      "src/B.jsx": "export const B = ({ size }) => <b className={`p-2 ${size}`} />;\n",
    });
    for (const f of ["src/A.jsx", "src/B.jsx"])
      await editTailwindClasses(root, [{ src: await at(root, f, "<b"), changes: [{ prop: "padding", value: "24px" }] }], theme);
    expect(await read(root, "src/A.jsx")).toContain('clsx("rounded p-6", className)');
    expect(await read(root, "src/B.jsx")).toContain("`p-6 ${size}`");
  });
});

describe("the component itself, styled by CSS", () => {
  const button =
    'export function Button({ variant = "solid", className, children }) {\n  const classes = ["btn", `btn--${variant}`, className].filter(Boolean).join(" ");\n  return <button className={classes}>{children}</button>;\n}\n';
  const css = ".btn {\n  font-size: 14px;\n}\n\n.btn--solid {\n  color: #ff0000;\n}\n\n.btn--quiet {\n  color: #008000;\n}\n";
  const page = 'import "./app.css";\nexport default function Page() {\n  return <main><Button>Save</Button><Button variant="quiet">Send</Button></main>;\n}\n';

  it("changes the rule of the variant that was picked", async () => {
    const root = await project({ "src/app.css": css, "src/Button.jsx": button, "src/Page.jsx": page });
    const src = await at(root, "src/Button.jsx", "<button");
    const set = async (n: number, prop: string, value: string, from: string) =>
      editStyleRule(root, { src, use: await at(root, "src/Page.jsx", "<Button", n), changes: [{ prop, value, from }] }, []);
    await set(1, "color", "blue", "rgb(0, 128, 0)");
    await set(0, "color", "black", "rgb(255, 0, 0)");
    await set(0, "font-size", "16px", "14px");
    expect(await read(root, "src/app.css")).toBe(css.replace("#008000", "blue").replace("#ff0000", "black").replace("14px", "16px"));
  });

  it("one that sets the property for itself keeps it, and the component still changes", async () => {
    const root = await project({ "src/app.css": css, "src/Button.jsx": button, "src/Page.jsx": page });
    const src = await at(root, "src/Button.jsx", "<button");
    const use = await at(root, "src/Page.jsx", "<Button");
    await editStyleRule(root, { src, usage: use, only: true, changes: [{ prop: "color", value: "blue", from: "rgb(255, 0, 0)" }] }, []);
    // The page shows blue here; the component says red.
    await editStyleRule(root, { src, use, changes: [{ prop: "color", value: "black", from: "rgb(0, 0, 255)" }] }, []);
    const after = await read(root, "src/app.css");
    expect(after).toContain(".btn--solid {\n  color: black;\n}");
    expect(after).toContain(".btn.button-save {\n  color: blue;\n}");
  });
});
