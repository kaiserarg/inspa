// Write a source file in one step (#298): write a temp file next to it, then rename it over
// the original. A plain writeFile truncates first, and the app's Vite dev server can read the
// file in that moment: it then hot-reloads an empty module ("export removed"), and its watcher
// can drop the follow-up change event, so the app stays blank until the file changes again.
// A rename is atomic, so every read sees either the old file or the whole new one.
// A write right after another one is a change that watcher drops too: see touch-again.ts.
import { AsyncLocalStorage } from "node:async_hooks";
import { chmodSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { chmod, rename, rm, stat, writeFile } from "node:fs/promises";
import { touchAgainIfJustChanged } from "./touch-again.js";
import { markInspaWrite } from "./write-marks.js";

let counter = 0;

/** Inside `fileJournal.run(new Map(), …)`: each file written, and its text before the first write (null: it wasn't there). */
export const fileJournal = new AsyncLocalStorage<Map<string, string | null>>();
function noteBefore(file: string): void {
  const journal = fileJournal.getStore();
  if (!journal || journal.has(file)) return;
  try {
    journal.set(file, readFileSync(file, "utf8"));
  } catch {
    journal.set(file, null);
  }
}

/** Windows refuses to rename over a file that is open: the dev server reading it, say. It is for a moment, so keep trying for this long. */
const HELD_MS = process.platform === "win32" ? 1000 : 0;
const isHeld = (e: unknown) => ["EPERM", "EACCES", "EBUSY"].includes((e as NodeJS.ErrnoException).code ?? "");

/**
 * `mode` sets the file's permission bits (e.g. 0o755 from a git tree); without it an existing
 * file keeps its own mode and a new one gets the default.
 */
export async function writeFileAtomic(file: string, data: string | Uint8Array, encoding?: BufferEncoding, modeOverride?: number): Promise<void> {
  const tmp = `${file}.inspa-${process.pid}-${++counter}.tmp`;
  const before = await stat(file).catch(() => undefined);
  const mode = modeOverride ?? (before && before.mode & 0o7777);
  try {
    await writeFile(tmp, data, encoding);
    if (mode !== undefined) await chmod(tmp, mode);
    const after = await stat(tmp);
    noteBefore(file);
    markInspaWrite(file);
    for (const until = Date.now() + HELD_MS; ; ) {
      try {
        await rename(tmp, file);
        break;
      } catch (e) {
        if (Date.now() >= until || !isHeld(e)) throw e;
        await new Promise((done) => setImmediate(done));
      }
    }
    touchAgainIfJustChanged(file, before, after);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

/**
 * The same write for synchronous callers (#239): `.inspa/controls.json` and the house rules are written
 * by request handlers that reply with the result, while the edit runner and the e2e specs read them.
 * A plain writeFileSync creates or truncates the file first, so a reader can see an empty file and
 * fall back to the defaults (`visualOnly` back on, say). Nothing else in this process runs between
 * the temp write and the rename.
 */
export function writeFileAtomicSync(file: string, data: string | Uint8Array, encoding?: BufferEncoding, modeOverride?: number): void {
  const tmp = `${file}.inspa-${process.pid}-${++counter}.tmp`;
  const before = statSync(file, { throwIfNoEntry: false });
  const mode = modeOverride ?? (before && before.mode & 0o7777);
  try {
    writeFileSync(tmp, data, encoding);
    if (mode !== undefined) chmodSync(tmp, mode);
    const after = statSync(tmp);
    noteBefore(file);
    markInspaWrite(file);
    for (const until = Date.now() + HELD_MS; ; ) {
      try {
        renameSync(tmp, file);
        break;
      } catch (e) {
        if (Date.now() >= until || !isHeld(e)) throw e;
      }
    }
    touchAgainIfJustChanged(file, before, after);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
