/**
 * Where a check render's time goes, step by step, for a test run that asks: with `INSPA_CHECK_TIMING` naming a file,
 * one JSON line per step is appended to it (the browser's launch, each page's newPage, goto and screenshot). Unset, as
 * it is for everyone else, nothing is recorded.
 */
import { appendFileSync } from "node:fs";

export interface CheckStep {
  step: string;
  /** When the step began (epoch ms). */
  at: number;
  ms: number;
  note?: string;
}

function record(line: CheckStep): void {
  const file = process.env.INSPA_CHECK_TIMING;
  if (!file) return;
  try {
    appendFileSync(file, `${JSON.stringify(line)}\n`);
  } catch {
    // Timing is never worth a failed look.
  }
}

/** Run `fn`, recording how long it took (also when it throws). `note` is read after it. */
export async function timed<T>(step: string, fn: () => Promise<T>, note?: () => string): Promise<T> {
  const at = Date.now();
  try {
    return await fn();
  } finally {
    record({ step, at, ms: Date.now() - at, ...(note ? { note: note() } : {}) });
  }
}

/** A moment worth seeing next to the steps. */
export const mark = (step: string, note?: string): void => record({ step, at: Date.now(), ms: 0, ...(note ? { note } : {}) });
