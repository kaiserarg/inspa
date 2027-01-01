import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CodeWatch, MAX_CODE_LINES, type CodeEvent } from "./code-watch.js";

let dir: string;
const got: CodeEvent[] = [];
const watch = (was: string | null | undefined) =>
  new CodeWatch(
    dir,
    async (files) => new Map(files.map((f) => [f, was])),
    (e) => got.push(e),
  );
const wrote = (file: string) => ({ type: "file-changed", message: `Edited ${file}`, file }) as const;

beforeEach(async () => {
  got.length = 0;
  dir = await mkdtemp(join(tmpdir(), "inspa-cw-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("CodeWatch", () => {
  it("shows a write that was reported before it happened", async () => {
    await writeFile(join(dir, "a.ts"), "one\n");
    const w = watch("one\n");
    w.see(wrote("a.ts"));
    await w.look();
    expect(got).toEqual([]);
    await writeFile(join(dir, "a.ts"), "two\n");
    await w.look();
    w.stop();
    expect(got).toEqual([expect.objectContaining({ type: "code", file: "a.ts", added: 1, removed: 1, diff: expect.stringContaining("+two") })]);
  });

  it("shows two writes to a file as two changes, and a new file as added", async () => {
    const w = watch(null);
    await writeFile(join(dir, "a.ts"), "one\n");
    w.see(wrote("a.ts"));
    await w.look();
    await writeFile(join(dir, "a.ts"), "one\ntwo\n");
    w.see(wrote("a.ts"));
    await w.look();
    w.stop();
    expect(got.map((e) => [e.status, e.added, e.removed])).toEqual([
      ["added", 1, 0],
      [undefined, 1, 0],
    ]);
  });

  it("cuts a long change and says so", async () => {
    const w = watch(null);
    await writeFile(join(dir, "a.ts"), "x\n".repeat(500));
    w.see(wrote("a.ts"));
    await w.look();
    w.stop();
    expect(got[0]).toMatchObject({ truncated: true, added: 500 });
    expect(got[0]!.diff.split("\n")).toHaveLength(MAX_CODE_LINES);
  });

  it("never shows a file of keys, or a file it has no earlier text of", async () => {
    const w = watch(undefined);
    await writeFile(join(dir, ".env.local"), "A=1\n");
    await writeFile(join(dir, "b.ts"), "b\n");
    w.see(wrote(".env.local"));
    w.see(wrote("b.ts"));
    await w.look();
    w.stop();
    expect(got).toEqual([]);
  });
});
