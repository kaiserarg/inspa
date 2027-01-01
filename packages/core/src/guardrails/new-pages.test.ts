import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { FileDiff } from "@inspa/protocol";
import { onlyAddsPages } from "./new-pages.js";

let root: string;
beforeEach(() => void (root = mkdtempSync(path.join(tmpdir(), "inspa-only-new-"))));
afterEach(() => rmSync(root, { recursive: true, force: true }));

const night: FileDiff = { file: "Night.jsx", status: "added", diff: "@@ -0,0 +1 @@\n+x", added: 1, removed: 0 };
const route = (p: string, file: string, line?: number) => ({ path: p, page: { file, line: 1, component: "X" }, file: "App.jsx", ...(line ? { line } : {}) });

/** The router from marked lines: ` ` was there, `+` is new, `-` is gone. */
function check(marked: string, more: FileDiff[] = []): boolean {
  const all = marked.replace(/^\n/, "").trimEnd().split("\n");
  const now = all.filter((l) => !l.startsWith("-")).map((l) => l.slice(1));
  writeFileSync(path.join(root, "App.jsx"), now.join("\n") + "\n");
  const at = (p: string) => now.findIndex((l) => l.includes(`"${p}"`)) + 1;
  const diff = `@@ -1,9 +1,9 @@\n${all.join("\n")}`;
  const routes = [route("/", "Home.jsx", at("/")), route("/night", "Night.jsx", at("/night"))];
  return onlyAddsPages(root, [night, { file: "App.jsx", status: "modified", diff, added: 1, removed: 0 }, ...more], routes, "/");
}

const app = (extra: { top?: string; before?: string; route?: string } = {}) => `
 import Home from "./Home";
${extra.top ?? '+import Night from "./Night";'}
 export const App = () => (
   <div>
${extra.before ? `${extra.before}\n` : ""}     <Routes>
       <Route path="/" element={<Home />} />
${extra.route ?? '+      <Route path="/night" element={<Night />} />'}
     </Routes>
   </div>
 );`;

it.each<[string, boolean, string]>([
  ["a route and its import", true, app()],
  ["a lazy page", true, app({ top: '+const Night = lazy(() => import("./Night"));' })],
  ["a route over several lines", true, app({ route: '+      <Route\n+        path="/night"\n+        element={<Night />}\n+      />' })],
  ["an import with one more name", true, app({ top: '-import { Route } from "r";\n+import { Route, Routes } from "r";\n+import Night from "./Night";' })],
  ["a banner above the pages too", false, app({ before: "+    <Banner />" })],
  ["something else of the app taken away", false, app({ before: "-    <Banner />" })],
  ["another file behind Home's name", false, app({ top: '-import Home from "./Home";\n+import Home from "./Other";' })],
  ["a stylesheet for every page", false, app({ top: '+import "./night.css";\n+import Night from "./Night";' })],
  ["a list of routes", true, ' const routes = [\n   { path: "/", element: <Home /> },\n+  { path: "/night", element: <Night /> },\n ];'],
  [
    "Home's entry in the list changed",
    false,
    ' const routes = [\n   {\n     path: "/",\n+    handle: wide,\n   },\n+  { path: "/night", element: <Night /> },\n ];',
  ],
])("%s: only adds pages is %s", (_, want, marked) => {
  expect(check(marked)).toBe(want);
});

it("a changed part, or a new layout around the pages, is more than new pages", () => {
  const more = (file: string, status: FileDiff["status"]): FileDiff => ({ file, status, diff: "@@ -1 +1 @@\n+x", added: 1, removed: 0 });
  expect(check(app(), [more("NightCard.jsx", "added")])).toBe(true);
  expect(check(app(), [more("Header.jsx", "modified")])).toBe(false);
  expect(check(app(), [more("app/layout.tsx", "added")])).toBe(false);
});

it("with file routes there is no router to change, and the page it was asked for on may be the new one", () => {
  const routes = [route("/", "Home.jsx"), route("/night", "Night.jsx")];
  expect(onlyAddsPages(root, [night], routes, "/")).toBe(true);
  expect(onlyAddsPages(root, [night], routes, "/night")).toBe(false);
});
