// `inspa run` and `inspa engine`: the arguments, what is sent, what is printed, and the exit code.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NOBODY_HERE, parseRunArgs, runEngine, runRequest, type RunDeps } from "./request-cli.js";
import { writeServerInfo } from "./selection-api.js";

let root: string;
let server: Server | undefined;
let out = "";
let err = "";
const io = { out: (t: string) => void (out += t), err: (t: string) => void (err += t) };
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "inspa-request-"));
  out = err = "";
});
afterEach(async () => {
  if (server) await new Promise<void>((r) => server!.close(() => r()));
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

interface Call {
  url: string;
  token: unknown;
  body: Record<string, unknown>;
}
/** An Inspa that answers an edit with `events`; the ones after a question wait for its answer. */
async function inspa(events: unknown[], status = 200): Promise<Call[]> {
  const calls: Call[] = [];
  let answered: () => void = () => undefined;
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      if (req.url === "/api/config") return res.end("{}");
      if (req.url === "/api/designs") return res.end(JSON.stringify({ open: "d", designs: [{ slug: "d", name: "Billing" }] }));
      calls.push({ url: req.url!, token: req.headers["x-inspa-token"], body: JSON.parse(raw || "{}") as Record<string, unknown> });
      if (req.url === "/api/runs/answer") {
        res.end("{}");
        return answered();
      }
      res.writeHead(status, { "content-type": "application/x-ndjson" });
      for (const e of events) {
        const wait = (e as { type: string }).type === "question" ? new Promise<void>((r) => (answered = r)) : undefined;
        res.write(`${JSON.stringify(e)}\n`);
        await wait;
      }
      res.end();
    });
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  await writeServerInfo(root, { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, pid: process.pid, token: "a-token" });
  return calls;
}
const deps = (over: Partial<RunDeps> = {}): RunDeps => ({ root, start: () => Promise.reject(new Error("not expected")), ...over });
const done = { type: "done", jobId: "j1", files: ["src/Billing.tsx"], summary: "Added a billing page.", durationMs: 1 };

describe("inspa run", () => {
  it("reads its arguments, and says what is wrong with them", () => {
    expect(parseRunArgs(["Add a page", "--page", "billing", "--json"])).toEqual({ request: "Add a page", page: "/billing", json: true });
    expect(parseRunArgs(["--json"])).toMatch(/Say what to change/);
    expect(parseRunArgs(["x", "--page"])).toBe("--page needs a value.");
    expect(parseRunArgs(["x", "--nope"])).toBe("There is no option --nope.");
  });

  it("sends the request to the Inspa that is open, and prints what came of it", async () => {
    const calls = await inspa([{ type: "agent-output", jobId: "j1", event: { type: "status", message: "Reading" } }, done]);
    expect(await runRequest(["Add a billing page", "--page", "/billing"], io, deps())).toBe(0);
    expect(calls).toEqual([
      { url: "/api/edit", token: "a-token", body: { prompt: "Add a billing page", target: { kind: "open", focus: "/billing" }, route: "/billing" } },
    ]);
    expect(out).toMatch(/^Added a billing page\.\n\n {2}src\/Billing\.tsx\n\nIt's in the design "Billing"\. Open this project in Inspa/);
    expect(err).toBe("Reading\n");
  });

  it("starts Inspa when none is open, and stops it after, also when the change fails", async () => {
    await inspa([{ type: "error", jobId: "j1", reason: "agent-failed", message: "It stopped.", files: [] }]);
    await writeServerInfo(root, { url: "http://127.0.0.1:1", pid: process.pid });
    const url = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
    const did: string[] = [];
    const start: RunDeps["start"] = async () => {
      did.push("start");
      await writeServerInfo(root, { url, pid: process.pid });
      return { root, stop: async () => void did.push("stop") };
    };
    expect(await runRequest(["x"], io, deps({ start }))).toBe(1);
    expect(did).toEqual(["start", "stop"]);
    expect(err).toContain("It stopped.");
  });

  it("passes a question on, and tells the agent to choose when nobody is there", async () => {
    const calls = await inspa([{ type: "question", runId: "j1", questionId: "q1", text: "Monthly or yearly?", quickAnswers: ["Monthly", "Yearly"] }, done]);
    const asked: string[] = [];
    await runRequest(["x"], io, deps({ ask: async (q) => (asked.push(q), "Yearly") }));
    expect(asked).toEqual(["Monthly or yearly? (Monthly / Yearly) "]);
    expect(calls[1]).toMatchObject({ url: "/api/runs/answer", body: { runId: "j1", questionId: "q1", answer: "Yearly" } });
    await runRequest(["x"], io, deps());
    expect(calls[3]!.body.answer).toBe(NOBODY_HERE);
  });

  it("says when the change waits for a yes, and prints JSON when asked", async () => {
    await inspa([{ ...done, needsApproval: { id: "j1", reasons: [], files: done.files } }]);
    expect(await runRequest(["x", "--json"], io, deps())).toBe(2);
    expect(JSON.parse(out)).toMatchObject({ ok: true, files: ["src/Billing.tsx"], needsApproval: { id: "j1" } });
  });

  it("gives the reason when Inspa refuses", async () => {
    await inspa([{ ok: false, error: "Another edit is still running." }], 409);
    expect(await runRequest(["x"], io, deps())).toBe(1);
    expect(err).toContain("Another edit is still running.");
  });
});

describe("inspa engine", () => {
  const engine = async (...argv: string[]) => {
    out = err = "";
    return runEngine(argv, io, root);
  };

  it("writes the project's own once, and shows what is in it", async () => {
    expect(await engine("init")).toBe(0);
    expect(out).toContain("inspa/engine/engine.json");
    expect(await engine("init")).toBe(0);
    expect(out).toContain("already set up");
    expect(await engine()).toBe(0);
    expect(out).toMatch(/Review +new pages and bigger changes/);
    expect(out).toContain("Controls work");
  });

  it("swaps, makes and lists them, and says what it can't do", async () => {
    expect(await engine("use", "careful")).toBe(0);
    expect(await engine("list")).toBe(0);
    expect(out).toMatch(/^ {2}standard .*\n\* careful /);
    expect(await engine("new", "Our", "way")).toBe(0);
    expect(out).toContain("inspa/engines/our-way/checks/fits-in.md");
    expect(await engine("use", "nope")).toBe(1);
    expect(err).toContain('There is no engine called "nope"');
    expect(await engine("use")).toBe(1);
    expect(err).toContain("say which one");
    expect(await engine("nope")).toBe(1);
  });
});
