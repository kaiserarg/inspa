/**
 * Copy and paste on the real Inspa server with a design session, on a temp git copy of examples/ledgerly: a copy changes
 * nothing, a paste is one `insert` step that undo takes back, and no agent runs.
 */
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentAdapter } from "@inspa/core";
import { createSessionState, startInspaServer, type InspaServer } from "../src/index.js";
import { useLedgerlyRepo } from "./fixtures/ledgerly-repo.js";

const PAGE = "src/billing/InvoicesPage.tsx";
const TABLE = "src/billing/InvoiceTable.tsx";
const SETTINGS = "src/settings/SettingsPage.tsx";

let dir: string;
let server: InspaServer | undefined;
let agentRuns = 0;
const agent: AgentAdapter = {
  name: "never",
  run: async () => {
    agentRuns++;
    throw new Error("the agent must not run for a paste");
  },
};

const read = (f: string) => readFileSync(join(dir, f), "utf8");
function loc(file: string, needle: string): string {
  const lines = read(file).split(/\r?\n/);
  const i = lines.findIndex((l) => l.includes(needle));
  return `${file}:${i + 1}:${lines[i]!.indexOf(needle) + 1}`;
}
const repo = useLedgerlyRepo("inspa-copy-paste-");

beforeEach(async () => {
  dir = repo();
  agentRuns = 0;
  const session = createSessionState(dir);
  server = await startInspaServer({
    uiDir: fileURLToPath(new URL("./fixtures/fake-ui/", import.meta.url)),
    appUrl: "http://localhost:5999/",
    port: 0,
    edit: { root: dir, agent, session },
    api: async (req, res) => session.handle(req, res),
  });
});
afterEach(async () => {
  await server?.close();
  server = undefined;
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const headers = () => ({ "content-type": "application/json", origin: new URL(server!.url).origin });
const post = async (path: string, body: unknown = {}) => {
  const res = await fetch(new URL(path, server!.url), { method: "POST", headers: headers(), body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

describe("copy and paste API", () => {
  it("pastes a button beside itself twice, two steps, and undo takes one back", async () => {
    const original = read(PAGE);
    const button = loc(PAGE, "<Button>New invoice");
    const copied = await post("/api/copy", { srcs: [button] });
    expect(copied.status).toBe(200);
    expect(read(PAGE)).toBe(original);
    const first = await post("/api/paste", { target: button, clip: copied.body.clip, route: "/invoices" });
    expect(first).toMatchObject({ status: 200, body: { ok: true, file: PAGE, message: "Pasted Button", step: 1 } });
    const at = (first.body.srcs as string[])[0]!;
    expect((await post("/api/paste", { target: at, clip: copied.body.clip })).body).toMatchObject({ step: 2 });
    const line = "            <Button>New invoice</Button>\n";
    expect(read(PAGE)).toBe(original.replace(line, line.repeat(3)));
    const session = (await (await fetch(new URL("/api/session", server!.url), { headers: headers() })).json()) as { session: { steps: unknown[] } };
    expect(session.session.steps[1]).toMatchObject({
      kind: "insert",
      prompt: "Pasted <Button> after <Button>",
      component: "Button",
      src: at,
      route: "/invoices",
    });
    expect((await post("/api/undo")).status).toBe(200);
    expect(read(PAGE)).toBe(original.replace(line, line.repeat(2)));
    expect(agentRuns).toBe(0);
  });

  it("a pill from the table keeps its word on another page, and is refused in words when that isn't known", async () => {
    const pill = loc(TABLE, "<StatusPill");
    const target = loc(SETTINGS, "<Card");
    const plain = await post("/api/copy", { srcs: [pill] });
    const before = read(SETTINGS);
    expect(await post("/api/paste", { target, clip: plain.body.clip })).toMatchObject({ status: 422, body: { ok: false, reason: "data" } });
    expect(read(SETTINGS)).toBe(before);
    const copied = await post("/api/copy", { srcs: [pill], drawn: [[{ name: "StatusPill", props: { status: "Paid", children: [] } }]] });
    expect((await post("/api/paste", { target, clip: copied.body.clip })).status).toBe(200);
    expect(read(SETTINGS)).toContain('        </label>\n        <StatusPill status="Paid" />\n      </Card>');
    expect(read(SETTINGS)).toContain('import { StatusPill } from "../components/StatusPill.js";\n');
  });

  it("refuses what isn't a copy", async () => {
    expect((await post("/api/copy", { srcs: [] })).status).toBe(400);
    expect((await post("/api/paste", { target: loc(PAGE, "<Card"), clip: { items: [] } })).status).toBe(400);
    expect((await post("/api/copy", { srcs: [`${PAGE}:1:1`] })).status).toBe(422);
  });
});
