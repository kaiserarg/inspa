/**
 * The comments somebody is writing on a design in reviewer mode, kept in Inspa's settings folder until they are sent:
 * one file for each pull request, which only this account can read.
 *
 * It also remembers what was sent. Two windows can have the same design open, and a comment that one of them sent must
 * not come back from the other as a draft.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PinDraftSchema, PinIdSchema, VerdictSchema } from "@inspa/protocol";
import { z } from "zod";

/** `tried`: when GitHub was asked to take it, while the answer is missing. */
const Tried = { tried: z.number().optional() };
const KeptSchema = z.object({
  drafts: z.array(PinDraftSchema.extend(Tried)),
  /** What the person thinks of this version of the design. */
  verdict: z.object({ id: PinIdSchema, is: VerdictSchema, version: z.number().int().positive(), ...Tried }).nullable(),
  /** The newest last. */
  sent: z.array(z.string()),
});
export type KeptDrafts = z.infer<typeof KeptSchema>;

const MAX_SENT = 1000;

export const draftsFile = (folder: string, repo: string, pullRequest: number): string =>
  path.join(folder, "review-drafts", `${createHash("sha256").update(`${repo.toLowerCase()}#${pullRequest}`).digest("hex").slice(0, 32)}.json`);

export function readDrafts(file: string): KeptDrafts {
  const none: KeptDrafts = { drafts: [], verdict: null, sent: [] };
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return none;
    throw e;
  }
  try {
    return KeptSchema.parse(JSON.parse(text));
  } catch {
    // Damaged, or from a newer Inspa: somebody's words may still be read from it by hand.
    renameSync(file, `${file}.old`);
    return none;
  }
}

/** Changes the file at once, so no other change in this program comes in between. */
export function changeDrafts(file: string, change: (kept: KeptDrafts) => void): KeptDrafts {
  const kept = readDrafts(file);
  change(kept);
  kept.sent = kept.sent.slice(-MAX_SENT);
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(kept)}\n`, { mode: 0o600 });
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
  return kept;
}
