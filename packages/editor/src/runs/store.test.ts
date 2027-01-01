import { describe, expect, it } from "vitest";
import { createRunsStore, type Run } from "./store.js";

const run = (id: string, state: Run["state"], extra: Partial<Run> = {}): Run => ({ id, prompt: `prompt ${id}`, state, by: "me", at: 1000, ...extra });

describe("the runs store", () => {
  it("adds, patches and removes runs", () => {
    const s = createRunsStore();
    s.getState().add(run("a", "queued"));
    s.getState().add(run("b", "queued"));
    s.getState().patch("a", { state: "running", chat: "c1" });
    s.getState().remove("b");
    expect(s.getState().runs).toEqual([run("a", "running", { chat: "c1" })]);
  });
});
