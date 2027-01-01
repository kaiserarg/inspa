import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { designContents } from "./contents.js";
import { PrototypePageError, readPrototypePages, setPrototypePage, withoutPages } from "./prototype-pages.js";
import { checkpoint, createSession, type Session } from "./session.js";

let root: string;
let s: Session;
const sh = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const write = (files: Record<string, string>) => {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    writeFileSync(path.join(root, f), text);
  }
};
const step = async (files: Record<string, string>) => {
  write(files);
  await checkpoint(s, { kind: "text", summary: "Text" });
};
const start = async (files: Record<string, string>) => {
  write({ ".gitignore": ".inspa/\n", ...files });
  sh("add", ".");
  sh("commit", "-qm", "init");
  s = await createSession(root, { name: "D" });
};
const page = (name: string, more = "") => `${more}export default function ${name}() {\n  return <main>${name}</main>;\n}\n`;
const app = (imports: string, routes: string) =>
  `import { BrowserRouter, Route, Routes } from "react-router-dom";\nimport Home from "./pages/Home";\n${imports}\nexport default function App() {\n  return (\n    <BrowserRouter>\n      <Routes>\n        <Route path="/" element={<Home />} />\n${routes}      </Routes>\n    </BrowserRouter>\n  );\n}\n`;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "inspa-proto-pages-"));
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "d@example.com");
  sh("config", "user.name", "D");
  sh("config", "commit.gpgsign", "false");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("keeps a new page, what only it uses and its route out, and lets the rest go", async () => {
  await start({
    "package.json": '{"dependencies":{"react-router-dom":"6"}}',
    "src/App.tsx": app("", ""),
    "src/pages/Home.tsx": page("Home"),
    "src/Card.tsx": page("Card"),
  });
  await step({
    "src/App.tsx": app(
      'import Pricing from "./pages/Pricing";\nimport Plans from "./pages/Plans";\n',
      '        <Route path="/pricing" element={<Pricing />} />\n        <Route path="/plans" element={<Plans />} />\n',
    ),
    "src/pages/Pricing.tsx": page("Pricing", 'import Card from "../Card";\nimport Tier from "../Tier";\nimport "./pricing.css";\n'),
    "src/pages/pricing.css": "main {}\n",
    "src/Tier.tsx": page("Tier"),
    "src/pages/Pricing.test.tsx": 'import Pricing from "./Pricing";\nPricing;\n',
    "src/pages/Plans.tsx": page("Plans", 'import Card from "../Card";\n'),
    "src/Card.tsx": page("Card2"),
  });
  const all = (await designContents(s)).files.map((f) => f.file);
  expect(all).toHaveLength(7);

  expect(await setPrototypePage(root, "/pricing/", true)).toEqual(["/pricing"]);
  const { files, tree, base, stuck } = await designContents(s);
  expect(stuck).toEqual([]);
  expect(files.map((f) => f.file)).toEqual(["src/App.tsx", "src/Card.tsx", "src/pages/Plans.tsx"]);
  expect(sh("diff", "--name-only", base, tree).split("\n")).toEqual(["src/App.tsx", "src/Card.tsx", "src/pages/Plans.tsx"]);
  expect(`${sh("show", `${tree}:src/App.tsx`)}\n`).toBe(app('import Plans from "./pages/Plans";\n', '        <Route path="/plans" element={<Plans />} />\n'));

  // Its tag off: everything goes again.
  await setPrototypePage(root, "/pricing", false);
  expect((await designContents(s)).files.map((f) => f.file)).toEqual(all);
});

it("leaves no trace of the only new page in the routes file", async () => {
  await start({ "package.json": '{"dependencies":{"react-router-dom":"6"}}', "src/App.tsx": app("", ""), "src/pages/Home.tsx": page("Home") });
  await step({
    "src/App.tsx": app('import Pricing from "./pages/Pricing";\n', '        <Route path="/pricing" element={<Pricing />} />\n').trimStart(),
    "src/pages/Pricing.tsx": page("Pricing"),
  });
  await setPrototypePage(root, "/pricing", true);
  const { files, tree, base, steps } = await designContents(s);
  expect(sh("diff", base, tree)).toBe("");
  expect(files).toEqual([]);
  expect(steps).toEqual([]);
});

it("keeps the changes of a page the app had, and Next.js's files beside it", async () => {
  await start({
    "package.json": '{"dependencies":{"next":"16"}}',
    "app/layout.tsx": page("L"),
    "app/page.tsx": page("Home"),
    "app/pricing/page.tsx": page("Pricing"),
  });
  await step({ "app/pricing/page.tsx": page("Pricing2"), "app/pricing/loading.tsx": page("Loading"), "app/page.tsx": page("Home2") });
  await setPrototypePage(root, "/pricing", true);
  expect((await designContents(s)).files).toEqual([{ file: "app/page.tsx", status: "changed" }]);
});

it("finds the page of an app that switches its pages by hand", async () => {
  const app =
    'import { Customers } from "./Customers";\nexport const App = () => <><a href="/customers">Customers</a>{path === "/customers" ? <Customers /> : <Home />}</>;\n';
  await start({ "package.json": '{"dependencies":{"react":"19"}}', "src/App.tsx": app, "src/Customers.tsx": "export const Customers = () => null;\n" });
  expect(await setPrototypePage(root, "/customers", true)).toEqual(["/customers"]);
});

it("says no for a page it can't place", async () => {
  await start({ "src/App.tsx": page("App") });
  await expect(setPrototypePage(root, "/nowhere", true)).rejects.toThrow(PrototypePageError);
  expect(readPrototypePages(root)).toEqual([]);
});

const without = (text: string) => {
  write({ "src/Pricing.tsx": page("Pricing"), "src/App.tsx": text });
  return withoutPages(root, "src/App.tsx", text, new Set(["src/Pricing.tsx"]));
};
it.each([
  [
    "a lazy route in a list",
    'const Pricing = lazy(() => import("./Pricing"));\nexport const routes = [\n  { path: "/", element: <Home /> },\n  { path: "/pricing", element: <Guard><Pricing /></Guard> },\n];\n',
    'export const routes = [\n  { path: "/", element: <Home /> },\n];\n',
  ],
  [
    "a map of pages",
    'import Pricing from "./Pricing";\nexport const pages = {\n  "/": Home,\n  "/pricing": Pricing,\n};\n',
    'export const pages = {\n  "/": Home,\n};\n',
  ],
  [
    "a chain of questions",
    'import Pricing from "./Pricing";\nexport const App = () => (path === "/pricing" ? <Pricing /> : <Home />);\n',
    "export const App = () => (<Home />);\n",
  ],
  [
    "an if",
    'import { Pricing } from "./Pricing";\nexport function App() {\n  if (path === "/pricing") return <Pricing />;\n  return <Home />;\n}\n',
    "export function App() {\n  return <Home />;\n}\n",
  ],
  ["what doesn't name it", 'import Home from "./Home";\nHome;\n', 'import Home from "./Home";\nHome;\n'],
  ["one it can't take out", 'import Pricing from "./Pricing";\nexport default Pricing;\n', null],
  [
    "a route with other routes in it",
    'import Pricing from "./Pricing";\nexport const r = <Routes><Route path="p" element={<Pricing />}><Route path="q" element={<Q />} /></Route></Routes>;\n',
    null,
  ],
])("takes a page out of %s", async (_, before, after) => {
  expect(without(before)).toBe(after);
});
