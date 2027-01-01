import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { EditHistory } from "@inspa/core";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createHandEditsApi } from "./hand-edits-api.js";
import { createSessionState, type SessionState } from "./session-state.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

const TSX = `import "./Card.css";

export function Card({ tone }: { tone: string }) {
  return (
    <div className="card">
      <h2 className="card-title">Hi</h2>
      <p className="note">One</p>
      <p className={tone}>Two</p>
    </div>
  );
}
`;
const CSS = `.card {\n  padding: 8px;\n}\n\n.card-title {\n  color: #0e0f12;\n}\n\n.note {\n  color: #0e0f12;\n}\n`;
const TITLE = "src/Card.tsx:6:7";
const NOTE = "src/Card.tsx:7:7";
const COMPUTED = "src/Card.tsx:8:7";

let dir: string;
let server: Server;
let base: string;
let session: SessionState;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "inspa-hand-edits-api-"));
  await mkdir(path.join(dir, "src"), { recursive: true });
  await writeFile(path.join(dir, "src/Card.tsx"), TSX);
  await writeFile(path.join(dir, "src/Card.css"), CSS);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "T");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "init");
  session = createSessionState(dir);
  const api = createHandEditsApi({ root: dir, session, history: new EditHistory() });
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

const post = (route: string, body: unknown = {}) =>
  fetch(base + route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const css = () => readFile(path.join(dir, "src/Card.css"), "utf8");
const paint = (src: string) => ({ kind: "style", src, changes: [{ prop: "color", value: "#b42318", from: "rgb(14, 15, 18)" }] });

it("writes several elements as one step, and one undo takes them all back", async () => {
  const res = await post("/api/hand-edits", { edits: [paint(TITLE), paint(NOTE)], title: "2 elements · Text color · ink → danger", route: "/" });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, files: ["src/Card.css"], refused: [], step: 1 });
  expect((await css()).match(/#b42318/g)).toHaveLength(2);
  const { steps } = ((await (await fetch(base + "/api/session")).json()) as { session: { steps: Array<Record<string, unknown>> } }).session;
  expect(steps.filter((s) => s.kind === "inspector")).toHaveLength(1);
  expect(steps.at(-1)).toMatchObject({ kind: "inspector", prompt: "2 elements · Text color · ink → danger", route: "/" });
  expect((await post("/api/session/undo")).status).toBe(200);
  expect(await css()).toBe(CSS);
});

it("leaves out one it can't write and says which, and writes the others", async () => {
  const body = (await (await post("/api/hand-edits", { edits: [paint(COMPUTED), paint(NOTE)] })).json()) as { refused: unknown[] };
  expect(body.refused).toEqual([{ index: 0, reason: "no-class", error: expect.any(String) }]);
  expect((await css()).match(/#b42318/g)).toHaveLength(1);
});

it("makes no step when there is nothing to write, and refuses what it can't read", async () => {
  const none = (await (await post("/api/hand-edits", { edits: [paint(COMPUTED)] })).json()) as Record<string, unknown>;
  expect(none).toMatchObject({ files: [], refused: [{ index: 0 }] });
  expect(none).not.toHaveProperty("step");
  expect((await post("/api/hand-edits", { edits: [] })).status).toBe(400);
  expect((await post("/api/hand-edits", { edits: [{ kind: "other", src: TITLE }] })).status).toBe(400);
  expect(await css()).toBe(CSS);
});
