// The chat's Changes list after a request that only adds pages: the new ones, whatever page the plan or the canvas named.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { FakeAgent, type AgentAdapter, type EditTask, type RunOptions } from "@inspa/core";
import { createEditApi } from "./edit-api.js";
import { createSessionState } from "./session-state.js";

let root: string;
let server: Server | undefined;
beforeEach(() => void (root = mkdtempSync(path.join(tmpdir(), "inspa-new-pages-"))));
afterEach(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

const write = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
};
const page = (name: string) => `export default function ${name}() {\n  return <main><h1>${name}</h1></main>;\n}\n`;
const routes = (names: string[]) =>
  `<BrowserRouter>\n      <Routes>\n${names.map((n) => `        <Route path="${n === "Home" ? "/" : `/${n.toLowerCase()}`}" element={<${n} />} />\n`).join("")}      </Routes>\n    </BrowserRouter>`;
const imports = (names: string[]) =>
  `import { BrowserRouter, Route, Routes } from "react-router-dom";\n${names.map((n) => `import ${n} from "./pages/${n}.jsx";\n`).join("")}`;
const inMain = (names: string[]) =>
  `import { createRoot } from "react-dom/client";\n${imports(names)}\ncreateRoot(document.getElementById("root")).render(\n    ${routes(names)},\n);\n`;
const inApp = (names: string[]) => `${imports(names)}\nexport default function App() {\n  return (\n    ${routes(names)}\n  );\n}\n`;

const NEW = ["Night", "Paper", "Bold"];
async function changed(router: "main" | "App", plan: Array<{ file: string; screen?: string }>, focus: string | undefined, also?: string) {
  const before = ["Home", "About"];
  write(
    "package.json",
    '{ "name": "a", "private": true, "scripts": { "dev": "vite" }, "dependencies": { "react": "19.0.0", "react-router-dom": "7.0.0", "vite": "7.0.0" } }\n',
  );
  write(".gitignore", ".inspa/\n");
  write("index.html", '<div id="root"></div><script type="module" src="/src/main.jsx"></script>\n');
  for (const n of before) write(`src/pages/${n}.jsx`, page(n));
  const file = `src/${router}.jsx`;
  if (router === "App")
    write("src/main.jsx", 'import { createRoot } from "react-dom/client";\nimport App from "./App.jsx";\ncreateRoot(document.body).render(<App />);\n');
  const source = router === "App" ? inApp : inMain;
  write(file, source(before));
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...a], { cwd: root });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  class Scripted extends FakeAgent {
    override async planOpen() {
      return plan.map((i) => `PLAN: ${i.file} | ${i.screen ?? ""} | why`).join("\n");
    }
    override async run(_task: EditTask, opts: RunOptions) {
      for (const n of NEW) write(`src/pages/${n}.jsx`, page(n));
      write(file, source([...before, ...NEW]));
      if (also) write(also, page("Changed"));
      const changedFiles = [...NEW.map((n) => `src/pages/${n}.jsx`), file, ...(also ? [also] : [])];
      for (const f of changedFiles) opts.onEvent?.({ type: "file-changed", message: f, file: f });
      return { changedFiles, summary: "Made three." };
    }
  }
  const state = createSessionState(root, { resume: false });
  const agent: AgentAdapter = new Scripted();
  const handle = createEditApi({ root, agent: () => agent, session: state });
  server = createServer((req, res) => {
    if (!handle(req, res, new URL(req.url ?? "/", "http://x").pathname)) res.writeHead(404).end();
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const res = await fetch(`${base}/api/edit`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/x-ndjson" },
    body: JSON.stringify({ prompt: "Make three versions of the home page", target: { kind: "open", visible: ["/", "/about"], ...(focus ? { focus } : {}) } }),
  });
  expect(JSON.parse((await res.text()).trim().split("\n").at(-1)!)).toMatchObject({ type: "done" });
  const t = (await (await fetch(`${base}/api/session/thread`)).json()) as { entries: Array<{ pages?: Array<{ route: string }> }> };
  return t.entries.at(-1)?.pages?.map((p) => p.route);
}
const planned = (screen?: string) => NEW.map((n) => ({ file: `src/pages/${n}.jsx`, ...(screen ? { screen } : {}) }));
const added = ["/bold", "/night", "/paper"];

it.each([
  ["the plan names Home", "main", planned("/"), undefined],
  ["the plan names Home, routes in App", "App", planned("/"), undefined],
  ["the plan names no page and Home is in focus", "main", planned(), "/"],
  ["the plan names every page and Home is in focus", "main", planned("*"), "/"],
] as const)("new versions of Home are the changed pages, not Home: %s", async (_, router, plan, focus) => {
  expect(await changed(router, [...plan, { file: `src/${router}.jsx` }], focus)).toEqual(added);
});

it("Home is one of them when its own file changed too", async () => {
  const plan = [...planned("/"), { file: "src/pages/Home.jsx", screen: "/" }, { file: "src/main.jsx" }];
  expect(await changed("main", plan, "/", "src/pages/Home.jsx")).toEqual(["/", ...added]);
});
