// #1134 (editor half of open runs, engine #1133): a prompt with nothing selected is sent with target kind `open` and no
// selection; the run's first step is the agent's plan, which the card shows and whose screens wear the aura; Retry sends
// it open again.
import { createSessionStore, type RunsStore } from "@inspa/editor";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditRequest, EditStreamEvent, InspaApi } from "../api.js";
import { type Aim, createRunsController, openTarget } from "./hostRuns.js";

const PLAN: EditStreamEvent = {
  type: "plan",
  jobId: "j1",
  screens: ["/invoices"],
  items: [{ file: "src/pages/Invoices.tsx", screen: "/invoices", why: "the Invoices screen" }],
};

const held = { approve: async () => undefined, reject: async () => undefined };

function until(store: RunsStore, ok: () => boolean): Promise<void> {
  return new Promise((done) => {
    if (ok()) return done();
    const off = store.subscribe(() => {
      if (!ok()) return;
      off();
      done();
    });
  });
}

describe("open runs from the editor (#1134)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends target open with no selection, and the plan event becomes the run's plan", async () => {
    const reqs: EditRequest[] = [];
    const api = {
      edit: async (req: EditRequest, opts: { onEvent?: (e: EditStreamEvent) => void }) => {
        reqs.push(req);
        opts.onEvent?.({ type: "started", jobId: "j1" });
        opts.onEvent?.(PLAN);
        return {};
      },
    } as unknown as InspaApi;
    const c = createRunsController(api, createSessionStore(), undefined, held);
    const id = c.send({ prompt: "make the invoices table header bold", target: { kind: "open", visible: ["/dashboard", "/invoices"] } });
    const run = () => c.store.getState().runs.find((r) => r.id === id)!;
    expect(run().src).toBeUndefined();
    expect(run().scope).toBeUndefined();
    await until(c.store, () => run().state === "landed");
    expect(reqs[0]).not.toHaveProperty("selection");
    expect(reqs[0]!.target).toEqual({ kind: "open", visible: ["/dashboard", "/invoices"] });
    expect(run().planned).toEqual({ screens: ["/invoices"], items: PLAN.items });
  });

  it("a message whose page is still being looked up shows at once, and is sent for that page once it is known", async () => {
    const reqs: EditRequest[] = [];
    const api = { edit: async (req: EditRequest) => (reqs.push(req), {}) } as unknown as InspaApi;
    const c = createRunsController(api, createSessionStore(), undefined, held);
    let found = (_: Aim) => {};
    const aim = new Promise<Aim>((r) => (found = r));
    const id = c.send({ prompt: "Make this louder", target: { kind: "open", focus: "/invoices" }, aim });
    const run = () => c.store.getState().runs.find((r) => r.id === id)!;
    expect(run().state).toBe("running");
    await new Promise((r) => setTimeout(r, 20));
    expect(reqs).toHaveLength(0);
    const selection = { src: "src/pages/Invoices.tsx:12:5" } as NonNullable<Aim["selection"]>;
    found({ selection, route: "/invoices", screen: { route: "/invoices", page: "src/pages/Invoices.tsx" } });
    await until(c.store, () => run().state === "landed");
    expect(reqs[0]).toMatchObject({ selection, route: "/invoices", screen: { route: "/invoices" } });
    expect(reqs[0]).not.toHaveProperty("target");
    expect(reqs[0]).not.toHaveProperty("aim");
    expect(run()).toMatchObject({ src: selection.src, scope: "screen", route: "/invoices" });
  });

  it("Retry sends a failed open run open again", async () => {
    const reqs: EditRequest[] = [];
    let calls = 0;
    const api = {
      edit: async (req: EditRequest) => {
        reqs.push(req);
        if (++calls === 1) throw Object.assign(new Error("The agent stopped"), { reason: "agent-failed" });
        return {};
      },
    } as unknown as InspaApi;
    const c = createRunsController(api, createSessionStore(), undefined, held);
    const id = c.send({ prompt: "add a footer to every screen", target: { kind: "open" } });
    const run = () => c.store.getState().runs.find((r) => r.id === id);
    await until(c.store, () => run()?.state === "failed");
    c.commands.retry!(id);
    await until(c.store, () => c.store.getState().runs.some((r) => r.state === "landed"));
    expect(reqs).toHaveLength(2);
    expect(reqs[1]!.target).toEqual({ kind: "open" });
    expect(reqs[1]).not.toHaveProperty("selection");
  });

  it("images and drawn marks ride an open edit (#1270)", async () => {
    const reqs: EditRequest[] = [];
    const api = {
      edit: async (req: EditRequest) => {
        reqs.push(req);
        return {};
      },
    } as unknown as InspaApi;
    const c = createRunsController(api, createSessionStore(), undefined, held);
    const image = { name: "ref.png", mime: "image/png", data: "aGk=" };
    c.send({ prompt: "Like this", target: { kind: "open" }, images: [image] as never });
    await until(c.store, () => c.store.getState().runs.some((r) => r.state === "landed"));
    expect(reqs[0]!.images).toEqual([image]);
    expect(reqs[0]!.target).toEqual({ kind: "open" });
    // CM-6 (#1515): the drawn marks ride the edit too.
    const marks = [{ n: 1, kind: "note" as const, text: "this one", rect: { x: 1, y: 2, width: 0, height: 0 } }];
    c.send({ prompt: "Like this mark", target: { kind: "open" }, marks });
    await until(c.store, () => reqs.length === 2);
    expect(reqs[1]!.marks).toEqual(marks);
  });

  it("a message the server is too busy for (an undo is going) waits its turn and goes then", async () => {
    let asked = 0;
    const api = {
      edit: async () => {
        if (++asked === 1) throw Object.assign(new Error("Another edit is still running."), { reason: "busy" });
        return {};
      },
    } as unknown as InspaApi;
    const c = createRunsController(api, createSessionStore(), undefined, held);
    c.send({ prompt: "Quieter", target: { kind: "open" } });
    await until(c.store, () => asked === 1 && c.store.getState().runs[0]?.state === "queued");
    await vi.waitFor(() => expect(c.store.getState().runs[0]?.state).toBe("landed"), 3000);
    expect(asked).toBe(2);
  });

  it("a page whose place in the code can't be proven goes again as an open run about that page", async () => {
    const reqs: EditRequest[] = [];
    const api = {
      edit: async (req: EditRequest) => {
        reqs.push(req);
        if (req.selection) throw Object.assign(new Error("not a token"), { reason: "stale-source" });
        return {};
      },
    } as unknown as InspaApi;
    const c = createRunsController(api, createSessionStore(), undefined, held);
    c.send({ prompt: "Quieter", selection: { src: "src/a.tsx:1" } as EditRequest["selection"], route: "/a", screen: { route: "/a", page: "src/a.tsx" } });
    await until(c.store, () => c.store.getState().runs.some((r) => r.state === "landed"));
    expect(reqs).toHaveLength(2);
    expect(reqs[1]).toMatchObject({ prompt: "Quieter", target: { kind: "open", visible: ["/a"], focus: "/a" } });
    expect(reqs[1]).not.toHaveProperty("selection");
  });

  it("openTarget keeps app routes only", () => {
    expect(openTarget({ visible: ["/a", "//evil.example/", "x", "/a"], focus: "/a" })).toEqual({ kind: "open", visible: ["/a"], focus: "/a" });
    expect(openTarget({ focus: "//evil.example/" })).toEqual({ kind: "open" });
  });
});
