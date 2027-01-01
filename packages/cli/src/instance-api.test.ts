import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EditHistory } from "@inspa/core";
import { createInstanceApi } from "./instance-api.js";
import { createSessionState, type SessionState } from "./session-state.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

let dir: string;
let server: Server;
let base: string;
let session: SessionState;
let history: EditHistory;

const CARD = `export function Card({ title, titleClassName }: { title: string; titleClassName?: string }) {\n  return <h3 className={\`text-sm \${titleClassName ?? ""}\`}>{title}</h3>;\n}\n`;
const PAGE = `import { Card } from "./Card";\nexport default function Page() {\n  return <main><Card titleClassName="text-3xl! text-red-500!" title="A" /><Card title="B" /></main>;\n}\n`;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "inspa-instance-api-"));
  await mkdir(path.join(dir, "src"), { recursive: true });
  await writeFile(path.join(dir, "src/Card.tsx"), CARD);
  await writeFile(path.join(dir, "src/Page.tsx"), PAGE);
  await writeFile(path.join(dir, "src/index.css"), `@import "tailwindcss";\n@theme { --color-brand: #ff3366; }\n`);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "T");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "init");
  session = createSessionState(dir);
  history = new EditHistory();
  const api = createInstanceApi({ root: dir, session, history });
  server = createServer((req, res) => {
    const p = new URL(req.url ?? "/", "http://x").pathname;
    if (!api(req, res, p) && !session.handle(req, res)) res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await rm(dir, { recursive: true, force: true });
});

const post = (route: string, body: unknown) =>
  fetch(base + route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const at = { src: "src/Card.tsx:2:10", sites: ["src/Page.tsx:3:16"] };

describe("/api/instance", () => {
  it("says what the component is, how far it reaches and what this use has for itself", async () => {
    const res = await post("/api/instance", at);
    expect(res.status).toBe(200);
    const info = await res.json();
    expect(info).toMatchObject({ component: "Card", places: 2, list: false });
    expect(info.overrides).toEqual(expect.arrayContaining(["font-size", "color"]));
    expect((await post("/api/instance", {})).status).toBe(400);
    expect((await fetch(base + "/api/instance")).status).toBe(405);
  });

  it("a reset gives one value back, then all of them, each as one step", async () => {
    const one = await post("/api/instance-reset", { ...at, props: ["color"], title: "Card · Color" });
    expect(one.status).toBe(200);
    expect(await one.json()).toMatchObject({ ok: true, files: ["src/Page.tsx"], step: 1 });
    expect(await readFile(path.join(dir, "src/Page.tsx"), "utf8")).toBe(PAGE.replace(" text-red-500!", ""));
    expect((await post("/api/instance-reset", at)).status).toBe(200);
    expect(await readFile(path.join(dir, "src/Page.tsx"), "utf8")).toBe(PAGE.replace(' titleClassName="text-3xl! text-red-500!"', ""));
    const none = await post("/api/instance-reset", at);
    expect(none.status).toBe(422);
    expect(await none.json()).toMatchObject({ reason: "unchanged" });
  });
});
