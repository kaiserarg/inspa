/**
 * "Run your project's checks first" in Create PR: the box that names the commands, the wait with Cancel, and the new
 * errors with Ask to fix and Send anyway. The daemon runs them (cli `project-checks.ts`); nothing is sent while they
 * run or while their errors are shown.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { checkEnding, type ProjectCheck, type ProjectChecksStatus } from "@inspa/protocol";
import { attachToComposer, useComposerListening } from "../composer/attach.js";
import { useCommands } from "../stores.js";

/** How often the run is asked about, and how long an edit still being made is waited for. */
const POLL_MS = 500;
const EDIT_WAIT_S = 60;

type Gate = { state: "running"; current: string } | { state: "found"; checks: ProjectCheck[]; go: () => unknown } | null;

const words = (e: unknown) => (e instanceof Error && e.message ? e.message : "Couldn't run your project's checks.");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What Ask to fix puts in the chat box. */
export function askToFix(checks: readonly ProjectCheck[]): string {
  const blocks = checks
    .filter((c) => c.outcome === "failed")
    .map((c) => {
      const rows = c.errors.map((e) => `- ${e.file ? `${e.file}${e.line ? `:${e.line}` : ""} ` : ""}${e.message}${e.rule ? ` (${e.rule})` : ""}`);
      return [`${c.name} (${c.command}): ${checkEnding(c)}`, ...rows].join("\n");
    });
  return ["These errors came with my changes, from the project's own checks. Please fix them.", ...blocks].join("\n\n");
}

export function useProjectChecks(cur: number, onError: (message: string) => void) {
  const c = useCommands();
  const [status, setStatus] = useState<ProjectChecksStatus | null>(null);
  const [gate, setGate] = useState<Gate>(null);
  /** The form waits for the first answer, so that the box never comes in above a button and moves it. */
  const [loaded, setLoaded] = useState(!c.projectChecks);
  /** The step that passed, or was sent anyway: sending it again doesn't check again. */
  const through = useRef<number | null>(null);
  /** Counts runs: what an older one still answers is dropped. */
  const runs = useRef(0);
  const running = useRef(false);

  const cancel = useCallback(() => {
    runs.current++;
    setGate(null);
    if (!running.current) return;
    running.current = false;
    void c.cancelProjectChecks?.().catch(() => undefined);
  }, [c]);

  useEffect(() => {
    let live = true;
    c.projectChecks?.().then(
      (s) => live && (setStatus(s), setLoaded(true)),
      () => live && setLoaded(true),
    );
    return () => {
      live = false;
    };
  }, [c, cur]);
  // Closing the pop-up stops the run: nothing would be sent after it anyway.
  useEffect(() => cancel, [cancel]);

  const setOn = (on: boolean) => {
    setStatus((s) => s && { ...s, on });
    void c.setProjectChecks?.(on).catch(() => undefined);
  };

  const run = async (go: () => unknown) => {
    const mine = ++runs.current;
    running.current = true;
    setGate({ state: "running", current: status!.commands[0]!.name });
    onError("");
    try {
      for (let left = EDIT_WAIT_S; ; left--) {
        try {
          await c.runProjectChecks!();
          break;
        } catch (e) {
          if (!left || mine !== runs.current || !/An edit is still running/.test(words(e))) throw e;
          await sleep(1000);
        }
      }
      for (;;) {
        const now = (await c.projectChecks!()).run;
        if (mine !== runs.current) return;
        if (now?.state === "running") {
          setGate({ state: "running", current: now.current });
          await sleep(POLL_MS);
          continue;
        }
        running.current = false;
        if (now?.state !== "done") throw new Error(now?.error ?? "Your design changed while the checks ran. Try again.");
        const passed = () => {
          through.current = cur;
          setGate(null);
          return go();
        };
        if (now.checks.every((x) => x.outcome === "passed")) void passed();
        else setGate({ state: "found", checks: now.checks, go: passed });
        return;
      }
    } catch (e) {
      if (mine !== runs.current) return;
      running.current = false;
      setGate(null);
      onError(words(e));
    }
  };

  return {
    loaded,
    commands: status?.commands ?? [],
    on: !!status?.on,
    setOn,
    gate,
    due: () => !!status?.on && status.commands.length > 0 && !!c.runProjectChecks && through.current !== cur,
    run,
    cancel,
  };
}

type Checks = ReturnType<typeof useProjectChecks>;

export function ChecksBox({ checks }: { checks: Checks }) {
  if (!checks.commands.length) return null;
  return (
    <div className="v-pr-checks">
      <label className="v-pr-ck">
        <input type="checkbox" checked={checks.on} onChange={(e) => checks.setOn(e.target.checked)} data-testid="handoff-checks" />
        Run your project's checks first
      </label>
      <ul aria-label="Commands it runs">
        {checks.commands.map((x) => (
          <li key={x.name} className="v-pr-mono" title={x.command}>
            {x.command}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ChecksRunning({ checks }: { checks: Checks }) {
  if (checks.gate?.state !== "running") return null;
  const now = checks.gate.current;
  return (
    <>
      <p className="v-pr-mono" data-testid="handoff-checking">
        {checks.commands.find((x) => x.name === now)?.command ?? now}
      </p>
      <button type="button" className="ip-kit-btn v-pr-go" onClick={checks.cancel} data-testid="handoff-checks-cancel">
        Cancel
      </button>
    </>
  );
}

export function ChecksFound({ checks, onAsked }: { checks: Checks; onAsked: () => void }) {
  const canAsk = useComposerListening();
  if (checks.gate?.state !== "found") return null;
  const { checks: results, go } = checks.gate;
  const errors = results.some((x) => x.outcome === "failed");
  return (
    <>
      <ul className="v-pr-found" data-testid="handoff-checks-found">
        {results.map((x) => (
          <li key={x.name}>
            <strong>{x.name}</strong>: {checkEnding(x)}
            {x.errors.length > 0 && (
              <ul>
                {x.errors.map((e, i) => (
                  <li key={i}>
                    {e.file && (
                      <span className="v-pr-mono">
                        {e.file}
                        {e.line ? `:${e.line}` : ""}
                      </span>
                    )}{" "}
                    {e.message}
                  </li>
                ))}
                {x.more ? <li>…and {x.more} more</li> : null}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {errors && canAsk && (
        <button
          type="button"
          className="ip-kit-btn ip-kit-btn--primary v-pr-go"
          onClick={() => {
            if (!attachToComposer(askToFix(results))) return;
            checks.cancel();
            onAsked();
          }}
          data-testid="handoff-checks-ask"
        >
          Ask to fix
        </button>
      )}
      <button type="button" className="ip-kit-btn v-pr-go" onClick={() => void go()} data-testid="handoff-checks-send">
        Send anyway
      </button>
      <button type="button" className="ip-kit-btn v-pr-sm" onClick={checks.cancel}>
        Back
      </button>
    </>
  );
}
