// The review before a change lands: what it asks, how its answer is read, and that it sends the agent back once.
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentAdapter, EditTask, RunOptions } from "@inspa/agents";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeAgent, runEdit, type EditEvent } from "../index.js";
import type { CheckInput } from "./check-pass.js";
import { parseReview, requestReview, reviewPrompt, reviews } from "./review.js";

const check = { file: "inspa/engine/checks/a.md", name: "Empty lists", text: "Say so.", truncated: false };
const input = (over: Partial<CheckInput> = {}): CheckInput => ({ root: "/app", attempt: 1, files: ["src/A.tsx"], before: {}, after: {}, ...over });

describe("the review's question and answer", () => {
  it("gives the request, the files, the screenshots and the project's own checks", () => {
    const text = reviewPrompt("Add a billing page", { checks: [check] }, input({ shots: [{ path: "/tmp/a.png", frame: "/billing", size: "1280×800" }] }));
    for (const s of ["Add a billing page", "src/A.tsx", "/tmp/a.png (/billing, 1280×800)", "Empty lists: Say so."]) expect(text).toContain(s);
    expect(reviewPrompt("x", { checks: [] }, input())).toContain("There is no screenshot");
  });

  it("reads OK, problems with and without a file, and nothing else", () => {
    expect(parseReview("I looked.\n**REVIEW: OK**")).toEqual([]);
    expect(parseReview("- PROBLEM: The chart is missing. | `src/Billing.tsx:12`\nPROBLEM: Save does nothing.")).toEqual([
      { message: "The chart is missing.", file: "src/Billing.tsx" },
      { message: "Save does nothing." },
    ]);
    expect(parseReview("Looks good to me")).toBeUndefined();
  });

  it("is for pages by default, for everything or for nothing when the engine says so", () => {
    expect([reviews({ review: "pages" }, true), reviews({ review: "pages" }, false)]).toEqual([true, false]);
    expect(reviews({ review: "always" }, false)).toBe(true);
    expect(reviews({ review: "off" }, true)).toBe(false);
  });
});

describe("the review as a critic", () => {
  const agent = (planOpen: AgentAdapter["planOpen"]) => ({ name: "a", planOpen }) as unknown as AgentAdapter;
  const task = () => ({ prompt: "x" }) as EditTask;
  const make = (a: AgentAdapter, timeoutMs?: number) =>
    requestReview({ agent: a, task, request: "x", engine: { checks: [] }, ...(timeoutMs ? { timeoutMs } : {}) });

  it("asks again only after it sent the change back, and once per look", async () => {
    let asked = 0;
    const ok = make(agent(async () => (asked++, "REVIEW: OK")))!;
    await ok.review(input());
    await ok.review(input());
    await ok.review(input({ attempt: 2 }));
    expect(asked).toBe(1);

    const said = ["PROBLEM: No chart. | src/A.tsx", "REVIEW: OK"];
    const sent = make(agent(async () => said.shift()!))!;
    expect(await sent.review(input())).toEqual([{ kind: "critic", message: "No chart.", file: "src/A.tsx", by: "review", blocking: true }]);
    expect(await sent.review(input({ attempt: 2 }))).toEqual([]);
    expect(said).toEqual([]);
  });

  it("fails with a reason when the answer can't be read or takes too long, and needs an agent that can answer", async () => {
    await expect(make(agent(async () => "hm"))!.review(input())).rejects.toThrow("couldn't be read");
    const slow = agent((_t, _p, o) => new Promise((_ok, no) => o.signal!.addEventListener("abort", () => no(new Error("aborted")))));
    await expect(make(slow, 10)!.review(input())).rejects.toThrow("took too long");
    expect(make({ name: "a" } as AgentAdapter)).toBeUndefined();
  });
});

describe("runEdit with the review", () => {
  const FIXTURE = fileURLToPath(new URL("../../test/fixtures/basic", import.meta.url));
  let dir: string;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "pipe" }).toString();
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "inspa-review-"));
    await cp(FIXTURE, dir, { recursive: true });
    git("init", "-q");
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "init");
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const openRun = { screens: [{ route: "/buttons", file: "src/Button.tsx", name: "Buttons" }], visible: ["/buttons"], focus: "/buttons", shell: [] };
  class Reviewed extends FakeAgent {
    prompts: string[] = [];
    edits: string[] = [];
    constructor(private answers: string[]) {
      super();
    }
    override async run(task: EditTask, opts: RunOptions) {
      this.edits.push(task.prompt);
      return super.run(task, opts);
    }
    override async planOpen(task: EditTask, prompt: string, opts: RunOptions) {
      if (!prompt.includes("REVIEW: OK")) return super.planOpen(task, prompt, opts);
      this.prompts.push(prompt);
      return this.answers.shift() ?? "REVIEW: OK";
    }
  }
  const go = async (agent: FakeAgent, review = true, open = true) => {
    const events: EditEvent[] = [];
    for await (const e of runEdit({
      root: dir,
      selection: { src: open ? "src/App.tsx:1" : "src/Button.tsx:3" },
      prompt: "make the buttons rounder",
      agent,
      ...(open ? { openRun } : {}),
      checkPass: review ? { review: true } : true,
    }))
      events.push(e);
    return events.at(-1) as Extract<EditEvent, { type: "done" }>;
  };

  it("says nothing about a change that is what was asked for", async () => {
    const agent = new Reviewed([]);
    const done = await go(agent);
    expect(done.type).toBe("done");
    expect(agent.prompts).toHaveLength(1);
    expect(agent.prompts[0]).toContain("make the buttons rounder");
    expect(agent.edits).toHaveLength(1);
    expect(done.summary).not.toMatch(/Needs a look|second look/);
  });

  it("sends the agent back once with what is wrong, and says it was fixed", async () => {
    const agent = new Reviewed(["PROBLEM: Only one button is rounder. | src/Button.tsx", "REVIEW: OK"]);
    const done = await go(agent);
    expect(agent.edits).toHaveLength(2);
    expect(agent.edits[1]).toContain("Only one button is rounder.");
    expect(done.summary).toContain("Fixed after a second look: Only one button is rounder.");
  });

  it("lands with what is still wrong when the second try didn't fix it", async () => {
    const agent = new Reviewed(["PROBLEM: Only one button is rounder.", "PROBLEM: The icon button is still square. Its radius is 0 in the code."]);
    const done = await go(agent);
    expect(agent.edits).toHaveLength(2);
    expect(done.type).toBe("done");
    expect(done.check?.marked).toBe(true);
    expect(done.summary).toContain("Needs a look: The icon button is still square.");
  });

  it("lands all the same when the review fails", async () => {
    const done = await go(new Reviewed(["no idea"]));
    expect(done.type).toBe("done");
    expect(done.summary).not.toContain("Needs a look");
  });

  it("isn't asked when the engine turns it off, for one picked element, or when the caller didn't ask for it", async () => {
    const one = new Reviewed([]);
    await go(one, true, false);
    const without = new Reviewed([]);
    await go(without, false);
    await mkdir(join(dir, "inspa/engine"), { recursive: true });
    await writeFile(join(dir, "inspa/engine/engine.json"), '{ "review": "off" }');
    const off = new Reviewed([]);
    await go(off);
    expect([one, without, off].map((a) => a.prompts.length)).toEqual([0, 0, 0]);
  });
});
