// @vitest-environment jsdom
// "Only here, or everywhere?" on the host's side: a hand edit waits for the answer, and "Only here" waits for the chat.
import { answerReach, createDocStore, createSessionStore, handSet, reach, type DesignWrite, type OverlayCommands } from "@inspa/editor";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { InspaApi } from "../api.js";
import { styleWriter, withEdits } from "./hostEdits.js";
import { saved, saving } from "./hostInspector.js";
import { sessionCommands } from "./sessionHost.js";
import { createRunsController, ONLY_THIS_PLACE, PROMPT_EVENT, type PromptDetail } from "./hostRuns.js";

const HEADER = { name: "PageHeader", file: "src/PageHeader.tsx", places: 4, pages: ["/", "/a"] };
const SRC = "src/PageHeader.tsx:14:9";
const style = { src: SRC, name: "h1", tag: "h1", changes: [{ prop: "font-weight", value: "500" }] } as unknown as DesignWrite;
const partAt = async () => HEADER;

const forget = () => reach.setState({ pick: "", answers: {}, said: null, asking: null });
beforeEach(forget);
afterEach(forget);

describe("a hand edit inside a shared part", () => {
  const texts = (part: unknown = HEADER) => {
    const wrote: unknown[] = [];
    const api = { partAt: async () => part, readText: async () => ({}), editText: async (r: unknown) => (wrote.push(r), { message: "Text changed" }) };
    const { editText } = withEdits(api as unknown as InspaApi, createDocStore(), {} as OverlayCommands);
    return { wrote, edit: () => editText!("f", { src: SRC, text: "Bills", before: "Invoices" }) };
  };

  it("writes nothing until they answer, then everywhere, and asks once", async () => {
    const { wrote, edit } = texts();
    const first = edit();
    await expect.poll(() => reach.getState().asking?.part.name).toBe("PageHeader");
    expect(wrote).toEqual([]);
    answerReach("PageHeader", "all");
    await first;
    await edit();
    expect(wrote).toHaveLength(2);
  });

  it("only here never writes the shared file and starts no agent: it waits for the chat, which is told to leave the file", async () => {
    const sent: unknown[] = [];
    const on = (e: Event) => void sent.push(e);
    window.addEventListener(PROMPT_EVENT, on);
    const { wrote, edit } = texts();
    const doing = edit();
    await expect.poll(() => reach.getState().asking).not.toBeNull();
    answerReach("PageHeader", "here");
    await doing;
    window.removeEventListener(PROMPT_EVENT, on);
    expect([wrote, sent]).toEqual([[], []]);
    const [w] = handSet.getState().waiting;
    expect(w!.ask).toContain("Leave alone: PageHeader (src/PageHeader.tsx)");
    expect(w!.title).not.toContain("src/");
    handSet.setState({ waiting: [] });
  });

  it("asks nothing about a part used once, or about how it looks: the panel says how far that goes", async () => {
    const { wrote, edit } = texts({ ...HEADER, places: 1, pages: ["/"] });
    await edit();
    expect(wrote).toHaveLength(1);
    await styleWriter(async (r) => !!wrote.push(r))(style);
    expect(wrote).toHaveLength(2);
    expect(reach.getState().asking).toBeNull();
  });

  it("an undo pressed while an edit is still looking up what it changes comes after it", async () => {
    const calls: string[] = [];
    let found = (_: null) => {};
    const api = {
      partAt: () => new Promise<null>((resolve) => (found = resolve)),
      readText: async () => ({}),
      editText: async () => (calls.push("edit"), { message: "Text changed" }),
      sessionAction: async (action: string) => (calls.push(action), { session: { steps: [], cur: 0 } }),
    } as unknown as InspaApi;
    const session = createSessionStore();
    session.setState({ cur: 1 });
    const doing = withEdits(api, createDocStore(), {} as OverlayCommands).editText!("f", { src: SRC, text: "Bills", before: "Invoices" });
    sessionCommands(api, session).undo!();
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toEqual([]);
    // Leaving the page now waits for both.
    expect(saving()).toBe(true);
    const left = saved().then(() => calls.push("left"));
    found(null);
    await doing;
    await left;
    expect(saving()).toBe(false);
    await expect.poll(() => calls).toEqual(["edit", "undo", "left"]);
  });

  it("deleting a piece of it waits too", async () => {
    const ops: unknown[] = [];
    const api = { partAt, structureEdit: async (r: unknown) => (ops.push(r), { message: "Deleted" }) } as unknown as InspaApi;
    const cmds = withEdits(api, createDocStore(), {} as OverlayCommands);
    const doing = cmds.structure!("f", "delete", [SRC]);
    await expect.poll(() => reach.getState().asking).not.toBeNull();
    expect(ops).toEqual([]);
    answerReach("PageHeader", "all");
    expect(await doing).toBe("Deleted");
    expect(ops).toHaveLength(1);
  });
});

it("Only here on a held message drops the change and asks again for this place alone", async () => {
  const sent: Array<Record<string, unknown>> = [];
  const dropped: string[] = [];
  const api = {
    session: async () => ({ steps: [] }),
    edit: async (req: Record<string, unknown>, opts?: { onEvent?: (e: unknown) => void }) => {
      sent.push(req);
      const held = { needsApproval: { id: "j1", ref: "r", reasons: ["shared"], maxFiles: 5, shared: [HEADER] } };
      opts?.onEvent?.({ type: "done", jobId: `j${sent.length}`, files: [HEADER.file], summary: "Done.", ...(sent.length === 1 ? held : {}) });
      return {};
    },
  } as unknown as InspaApi;
  const c = createRunsController(api, createSessionStore(), undefined, { approve: async () => undefined, reject: async (id) => void dropped.push(id) });
  const id = c.send({ prompt: "Make it bolder", selection: { src: SRC } as PromptDetail["selection"] });
  await expect.poll(() => c.store.getState().runs.find((r) => r.id === id)?.needs?.shared?.[0]?.name).toBe("PageHeader");
  c.commands.onlyHere!(id);
  await expect.poll(() => sent.length).toBe(2);
  expect(dropped).toEqual(["j1"]);
  expect(sent[0]).not.toHaveProperty("reach");
  expect(sent[1]).toMatchObject({ reach: "here" });
  expect(sent[1]!.prompt).toMatch(/^Make it bolder\n/);
  expect(sent[1]!.prompt).toContain(ONLY_THIS_PLACE);
  c.dispose();
});
