/**
 * What each write of a running agent changed, for the chat's progress: the agent says which file (before the write or
 * after it, by adapter), and the file is read once it changed and compared with what it held the last time.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentEvent } from "@inspa/agents";
import { buildFileDiff, readIfSmall } from "./diff.js";

/** A write is read this long after it was reported, or as soon as the agent does something else. */
const LOOK_MS = 300;
/** At most this many lines of one change are kept. */
export const MAX_CODE_LINES = 60;

/** Files that hold keys: their lines are never shown or kept. */
const SECRETS = /(?:^|\/)\.(?:env|npmrc|netrc)[^/]*$/;

type Content = Buffer | null | "too-big";
export type CodeEvent = Extract<AgentEvent, { type: "code" }>;

export class CodeWatch {
  /** What each file held when it was last read. */
  private readonly texts = new Map<string, Content>();
  /** The files it wrote so far: a write can be reported before it happens, so each look compares them all. */
  private readonly written = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private looking: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(
    private readonly root: string,
    /** What files held before the agent ran; undefined when that isn't known. */
    private readonly before: (files: string[]) => Promise<Map<string, string | null | undefined>>,
    private readonly emit: (event: CodeEvent) => void,
  ) {}

  /** An event of the agent: a write to look at, or a sign that the last one is over. */
  see(event: AgentEvent): void {
    if (this.stopped) return;
    if (event.type === "file-changed") {
      if (SECRETS.test(event.file)) return;
      // The write before it is over: each of two writes to a file is its own change.
      if (this.written.has(event.file)) void this.look();
      this.written.add(event.file);
      this.timer ??= setTimeout(() => {
        this.timer = undefined;
        void this.look();
      }, LOOK_MS);
    } else if (this.written.size) void this.look();
  }

  /** Everything reported so far was looked at. */
  look(): Promise<void> {
    const files = [...this.written];
    return (this.looking = this.looking.then(() => this.compare(files)).catch(() => undefined));
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private async compare(files: string[]): Promise<void> {
    for (const file of files) {
      if (this.stopped) return;
      if (!this.texts.has(file)) {
        const was = (await this.before([file])).get(file);
        this.texts.set(file, was === undefined ? "too-big" : was === null ? null : Buffer.from(was));
      }
      const was = this.texts.get(file)!;
      const now: Content = await readIfSmall(join(this.root, file));
      if (was === now || (Buffer.isBuffer(was) && Buffer.isBuffer(now) && was.equals(now))) continue;
      this.texts.set(file, now);
      if (was === "too-big") continue;
      const dir = await mkdtemp(join(tmpdir(), "inspa-code-"));
      try {
        const d = await buildFileDiff(dir, file, was, now);
        if (this.stopped || !d.diff) continue;
        const lines = d.diff.split("\n");
        this.emit({
          type: "code",
          message: `Changed ${file}`,
          file,
          diff: lines.slice(0, MAX_CODE_LINES).join("\n"),
          added: d.added,
          removed: d.removed,
          ...(d.status === "modified" ? {} : { status: d.status }),
          ...(d.truncated || lines.length > MAX_CODE_LINES ? { truncated: true } : {}),
        });
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }
}
