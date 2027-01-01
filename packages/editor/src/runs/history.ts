/** What the agent did, thought and said for one message, in order: the rows of the frame under its progress line. */
import type { ChatMessage } from "./chats.js";
import { list, partOf, stepLines, type StepKind } from "./steps.js";

type Step = ChatMessage["steps"][number];

export type HistoryRow =
  | { kind: "thought" | "said"; text: string }
  | { kind: StepKind | "plan"; text: string /** The files or commands behind the words. */; raw: string[] }
  | { kind: "code"; text: string; file: string; added: number; removed: number; diffs: string[]; truncated: boolean };

/** The rows; with `going`, the last step is still happening. */
export function historyOf(steps: readonly Step[], going = false): HistoryRow[] {
  const rows: HistoryRow[] = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]!;
    if (s.kind === "thought" || s.kind === "said") rows.push({ kind: s.kind, text: s.activity });
    else if (s.kind === "plan") {
      const raw = s.activity.split("\n");
      rows.push({ kind: "plan", text: `Planned to change ${list([...new Set(raw.map(partOf))])}`, raw });
    } else if (s.code && s.file) {
      const { code, file } = s;
      const at = rows.at(-1);
      // Several writes to one file in a row are one change.
      if (at?.kind === "code" && at.file === file) {
        at.added += code.added;
        at.removed += code.removed;
        if (code.diff) at.diffs.push(code.diff);
        at.truncated ||= !!code.truncated;
      } else {
        const verb = code.status === "added" ? "Added" : code.status === "deleted" ? "Deleted" : "Changed";
        rows.push({
          kind: "code",
          text: `${verb} ${partOf(file)}`,
          file,
          added: code.added,
          removed: code.removed,
          diffs: code.diff ? [code.diff] : [],
          truncated: !!code.truncated,
        });
      }
    } else {
      // Plain steps up to the next words or change; one kind in a row is one line.
      let end = i + 1;
      while (end < steps.length && !steps[end]!.kind && !steps[end]!.code) end++;
      const some = steps.slice(i, end);
      for (const line of stepLines(some, going && end === steps.length)) rows.push(line);
      i = end - 1;
    }
  }
  return rows;
}
