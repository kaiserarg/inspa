/**
 * The review: before a change lands, the agent looks at the finished page once more and answers one question, "is this
 * what was asked for?". It reads the changed files and the check pass's screenshots, and holds them to the project's own
 * checks (`inspa/engine/checks`, engine.ts). What it finds goes back to the agent with the check pass's other blocking
 * findings, once; never a loop.
 *
 * It is a {@link CheckCritic}, and asks through the adapter's read-only question (`planOpen`), so it works with every
 * agent and can't change a file. The second look asks again only when the first one sent the change back. An answer that
 * can't be read, a failure or a review that takes too long is a note on the step, never the reason a change fails.
 */
import type { AgentAdapter, EditTask, RunOptions } from "@inspa/agents";
import type { CheckFinding, CheckResult } from "@inspa/protocol";
import type { Engine } from "../engine.js";
import type { CheckCritic, CheckInput } from "./check-pass.js";

/** The name on its findings (`by`). */
export const REVIEW_NAME = "review";
/** The most problems one review sends back. */
export const MAX_PROBLEMS = 4;
export const REVIEW_TIMEOUT_MS = 120_000;
/** How far it may read, in turns: a few files and the screenshots. */
const REVIEW_TURNS = 16;
const MAX_REQUEST = 4000;
const MAX_FILES = 20;
const MAX_MESSAGE = 400;

/** Whether this change is reviewed: `page` is a new page, a screen, or a request with nothing selected. */
export const reviews = (engine: Pick<Engine, "review">, page: boolean): boolean => engine.review === "always" || (engine.review === "pages" && page);

export function reviewPrompt(request: string, engine: Pick<Engine, "checks">, input: Pick<CheckInput, "files" | "shots">): string {
  const asked = request.length > MAX_REQUEST ? `${request.slice(0, MAX_REQUEST).trimEnd()}\n(shortened)` : request;
  const files = input.files.slice(0, MAX_FILES);
  const more = input.files.length - files.length;
  return [
    "A designer asked for a change to their app, and it was just made. Compare the result with what they asked for. Change nothing.",
    "",
    "What they asked for:",
    "<request>",
    asked,
    "</request>",
    "",
    `Files that changed: ${files.join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
    ...(input.shots?.length
      ? [
          "Screenshots of the page as it is now. Open them: they show what the designer sees, the top of the page at that size.",
          ...input.shots.map((s) => `- ${s.path} (${[s.frame, s.state, s.size].filter(Boolean).join(", ")})`),
        ]
      : ["There is no screenshot, so judge from the code."]),
    ...(engine.checks.length
      ? ["", "This project's own checks. Each one must hold for what changed:", ...engine.checks.map((c) => `- ${c.name}: ${c.text}`)]
      : []),
    "",
    "Report only what the designer would notice and send back:",
    "- something they asked for is missing, or only partly there",
    "- it shows, counts or marks the wrong things, or does the opposite of what they meant",
    "- a control that is part of the request does nothing",
    "- the page is blank or broken, or its content is cut off",
    ...(engine.checks.length ? ["- one of the project's own checks doesn't hold"] : []),
    "Leave out taste, code style, sample data, ideas for more, and anything that was like that before. Most changes are fine.",
    "",
    "End your answer with this line when nothing is wrong:",
    "REVIEW: OK",
    `Otherwise end with one line for each problem, the worst first, at most ${MAX_PROBLEMS}:`,
    "PROBLEM: <what is wrong and what it should be, in one plain sentence of at most 25 words, as the designer would say it> | <the file, when you know it>",
  ].join("\n");
}

/** The problems in the review's answer: none for `REVIEW: OK`, undefined when it says neither. */
export function parseReview(answer: string): Array<{ message: string; file?: string }> | undefined {
  const problems: Array<{ message: string; file?: string }> = [];
  let ok = false;
  for (const raw of answer.split(/\r?\n/)) {
    const line = raw.replace(/^[\s>*-]+/, "").replace(/\*\*/g, "");
    if (/^REVIEW:\s*OK\b/i.test(line)) ok = true;
    const said = /^PROBLEM:\s*(.+)$/i.exec(line)?.[1];
    if (!said) continue;
    const cut = said.lastIndexOf(" | ");
    const message = (cut < 0 ? said : said.slice(0, cut)).replace(/\s*\|\s*$/, "").trim();
    const file =
      cut < 0
        ? ""
        : said
            .slice(cut + 3)
            .replace(/[`\s]/g, "")
            .replace(/:\d.*$/, "");
    if (message)
      problems.push({ message: message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE - 1).trimEnd()}…` : message, ...(file ? { file } : {}) });
  }
  if (problems.length) return problems.slice(0, MAX_PROBLEMS);
  return ok ? [] : undefined;
}

export interface RequestReviewOptions {
  agent: AgentAdapter;
  /** The edit, for the adapter (its sandbox and context). */
  task: () => EditTask;
  /** What the designer asked for, in their words. */
  request: string;
  engine: Pick<Engine, "checks">;
  onEvent?: RunOptions["onEvent"];
  timeoutMs?: number;
}

/** The review as a critic of the check pass; undefined for an agent that can't answer a question without editing. */
export function requestReview(o: RequestReviewOptions): CheckCritic | undefined {
  const { agent } = o;
  if (!agent.planOpen) return undefined;
  const looks = new Map<number, Promise<CheckFinding[]>>();
  const look = async (input: CheckInput): Promise<CheckFinding[]> => {
    o.onEvent?.({ type: "status", message: "Comparing the result with what you asked for" });
    const late = AbortSignal.timeout(o.timeoutMs ?? REVIEW_TIMEOUT_MS);
    let answer: string;
    try {
      answer = await agent.planOpen!(o.task(), reviewPrompt(o.request, o.engine, input), {
        cwd: input.root,
        signal: input.signal ? AbortSignal.any([input.signal, late]) : late,
        turns: REVIEW_TURNS,
      });
    } catch (err) {
      if (late.aborted && !input.signal?.aborted) throw new Error("it took too long", { cause: err });
      throw err;
    }
    const problems = parseReview(answer);
    if (!problems) throw new Error("its answer couldn't be read");
    const files = new Set(input.files);
    return problems.map(({ message, file }) => ({
      kind: "critic" as const,
      message,
      ...(file && files.has(file) ? { file } : {}),
      by: REVIEW_NAME,
      blocking: true,
    }));
  };
  return {
    name: REVIEW_NAME,
    async review(input) {
      if (!input.files.length) return [];
      // The retry: only what this review sent back is asked about again, and not when the change is broken anyway.
      if (input.attempt > 1) {
        const before = looks.get(1);
        if (!before || !(await before.catch(() => [])).length || input.seen?.some((f) => f.blocking)) return [];
      }
      let found = looks.get(input.attempt);
      if (!found) looks.set(input.attempt, (found = look(input)));
      return found;
    },
  };
}

/** The review's outcome as a line of the step's summary, in words for the designer; undefined when there was none. */
export function reviewOutcome(result: CheckResult, first?: CheckResult): string | undefined {
  const of = (r: CheckResult | undefined) => r?.findings.filter((f) => f.by === REVIEW_NAME) ?? [];
  // The agent is given all of it; the designer, its first sentence.
  const brief = (text: string) => /^.{20,}?[.!?](?=\s|$)/s.exec(text)?.[0] ?? text;
  const say = (list: readonly CheckFinding[]) => (list.length === 1 ? ` ${brief(list[0]!.message)}` : list.map((f) => `\n- ${brief(f.message)}`).join(""));
  const left = of(result).filter((f) => f.blocking);
  if (left.length) return `Needs a look:${say(left)}`;
  const sent = of(first).filter((f) => f.blocking);
  // A retry that is still broken was not asked about again, so nothing says these were fixed.
  if (sent.length) return `${result.passed && !of(result).length ? "Fixed after a second look" : "Needs a look"}:${say(sent)}`;
  return undefined;
}
