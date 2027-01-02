import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeFileAtomic, writeFileAtomicSync } from "./atomic-write.js";
import { TOUCH_AGAIN_MS } from "./touch-again.js";

let dir = "";
let file = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "inspa-touch-"));
  file = join(dir, "tokens.css");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const mtime = () => statSync(file).mtimeMs;
const later = () => new Promise((done) => setTimeout(done, TOUCH_AGAIN_MS + 150));
/** The file as it was left `ago` ms before now. */
const changed = (ago: number) => {
  writeFileSync(file, "old");
  const at = new Date(Date.now() - ago);
  utimesSync(file, at, at);
};

const writers: Array<[string, (data: string, mode?: number) => unknown]> = [
  ["writeFileAtomic", (data, mode) => writeFileAtomic(file, data, "utf8", mode)],
  ["writeFileAtomicSync", (data, mode) => writeFileAtomicSync(file, data, "utf8", mode)],
];

describe.each(writers)("%s over a file that had just changed", (_name, write) => {
  it.each([undefined, 0o644])("touches it again once the dev server's watcher listens, with the content as written (mode %s)", async (mode) => {
    changed(0);
    await write("new", mode);
    const written = mtime();
    await later();
    expect(mtime()).toBeGreaterThan(written);
    expect(readFileSync(file, "utf8")).toBe("new");
  });

  it("leaves it alone when the change before was a while ago, or the file is new", async () => {
    changed(5000);
    await write("new");
    const written = mtime();
    await later();
    expect(mtime()).toBe(written);

    rmSync(file);
    await write("first");
    const first = mtime();
    await later();
    expect(mtime()).toBe(first);
  });

  it("leaves a file alone that somebody else wrote since, or removed", async () => {
    changed(0);
    await write("new");
    writeFileSync(file, "theirs");
    const at = new Date(Date.now() + 2000);
    utimesSync(file, at, at);
    const theirs = mtime();
    await later();
    expect(mtime()).toBe(theirs);

    changed(0);
    await write("new");
    rmSync(file);
    await later();
    expect(() => statSync(file)).toThrow();
  });
});
