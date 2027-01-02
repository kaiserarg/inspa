/**
 * Opening a pull request (`?pull=1&owner=&repo=&pr=`, from `inspa open` or an inspa:// link): what it is and who made
 * it, as GitHub says, then Review and Edit. Review shows the design's built pages, when they are kept beside the pull
 * request, and needs nothing else. Edit gets the project. Any web page can send someone here and Edit runs the project's
 * code, so Cancel has the focus and nothing is downloaded before a press. The work is pull-review.ts and pull-request.ts
 * in packages/cli/src/launcher.
 */
import { Dialog, Swirl } from "@inspa/editor/settings";
import { useEffect, useRef, useState } from "react";
import { request, stepStream } from "../../open-repo/client.js";
import { GithubSignIn, POLL_MS } from "../../open-repo/GithubSignIn.js";

/** What the address names, as it came: the launcher checks every part. */
export interface PullLink {
  owner: string;
  repo: string;
  pr?: string;
  branch?: string;
  headSha?: string;
}

export function pullOf(search: string): PullLink | null {
  const q = new URLSearchParams(search);
  if (q.get("pull") !== "1") return null;
  const [pr, branch, headSha] = [q.get("pr"), q.get("branch"), q.get("sha")];
  return { owner: q.get("owner") ?? "", repo: q.get("repo") ?? "", ...(pr ? { pr } : {}), ...(branch ? { branch } : {}), ...(headSha ? { headSha } : {}) };
}

/** What `POST /api/launcher/pull/describe` answers, as far as it is shown. */
export interface PullDescription {
  fullName: string;
  pr: number | null;
  title: string | null;
  author: string | null;
  fork: boolean;
  /** Null: a fork that was deleted. */
  headRepo: string | null;
  branch: string | null;
  headSha: string | null;
  state: string | null;
  moved: boolean;
  canPush: boolean;
  checked: boolean;
  notice?: string;
  problem?: "sign-in" | "no-access" | "gone" | "unreachable";
  /** Its built pages are there to review. */
  design: boolean;
}

interface PullStep {
  phase: string;
  text: string;
  percent?: number;
  path?: string;
  sha?: string;
  notes?: string[];
  message?: string;
}

type Phase =
  | { kind: "asking" }
  | { kind: "problem"; message: string; signIn: boolean; again: boolean }
  | { kind: "confirm"; pull: PullDescription }
  | { kind: "working"; text: string; percent?: number }
  /** Downloaded, and not what was confirmed: said before any of it runs. */
  | { kind: "changed"; path: string; notes: string[] };

const INTERRUPTED = "The download was interrupted. Try again.";

const sentence = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function OpenPull({
  link,
  onReview,
  onEdit,
  onClose,
  pollMs = POLL_MS,
}: {
  link: PullLink;
  /** Show the design of this pull request (`owner/name/pull/12`). Without one, only a tab that has it already: false when there is none. */
  onReview: (pull: string, repo: string, design?: { url: string; title: string }) => boolean;
  /** The pull request's folder is ready. */
  onEdit: (path: string) => void;
  onClose: () => void;
  pollMs?: number;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "asking" });
  const [attempt, setAttempt] = useState(0);
  const cancel = useRef<HTMLButtonElement>(null);
  const { kind } = phase;
  const again = () => {
    setPhase({ kind: "asking" });
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    let live = true;
    request<PullDescription>("POST", "/api/launcher/pull/describe", link).then(
      (pull) => {
        if (!live) return;
        // A branch without a pull request is nothing GitHub is asked about. Anything else it has to show first.
        if (pull.checked || pull.pr === null) return setPhase({ kind: "confirm", pull });
        const { problem } = pull;
        setPhase({
          kind: "problem",
          message: pull.notice ?? "Inspa could not check this pull request with GitHub.",
          signIn: problem === "sign-in" || problem === "no-access",
          again: problem === undefined || problem === "unreachable",
        });
      },
      (e: unknown) => live && setPhase({ kind: "problem", message: sentence(e), signIn: false, again: false }),
    );
    return () => {
      live = false;
    };
  }, [link, attempt]);

  // Enter never opens by accident: each time the dialog turns into something else, the way out has the focus.
  useEffect(() => cancel.current?.focus(), [kind]);

  // Closed while it downloads: it stops, and nothing opens by itself later.
  const downloading = useRef<string | null>(null);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      if (downloading.current) void request("DELETE", "/api/launcher/clone", { fullName: downloading.current }).catch(() => undefined);
    };
  }, []);

  const reviewing = useRef<AbortController | null>(null);
  useEffect(() => () => reviewing.current?.abort(), []);
  const review = async ({ fullName, pr }: PullDescription) => {
    const name = `${fullName}/pull/${pr}`;
    if (onReview(name, fullName)) return;
    setPhase({ kind: "working", text: "Getting the design" });
    const { signal } = (reviewing.current = new AbortController());
    try {
      const design = await request<{ url: string; title: string }>("POST", "/api/launcher/pull/review", link, signal);
      if (!signal.aborted) onReview(name, fullName, design);
    } catch (e) {
      if (!signal.aborted) setPhase({ kind: "problem", message: sentence(e), signIn: false, again: true });
    }
  };

  const edit = async (pull: PullDescription) => {
    downloading.current = pull.fullName;
    setPhase({ kind: "working", text: "Getting ready" });
    let last: PullStep | null = null;
    let problem = INTERRUPTED;
    try {
      const body = { ...link, ...(pull.headSha ? { confirmedSha: pull.headSha } : {}) };
      last = await stepStream<PullStep>("/api/launcher/pull/prepare", body, (step) => {
        if (!closed.current && step.phase !== "done" && step.phase !== "failed") setPhase({ kind: "working", text: step.text, percent: step.percent });
      });
      if (last?.phase === "failed") problem = last.message ?? last.text;
    } catch (e) {
      problem = sentence(e);
    }
    if (closed.current) return;
    downloading.current = null;
    if (last?.phase !== "done" || !last.path) return setPhase({ kind: "problem", message: problem, signIn: false, again: true });
    const { path, notes = [] } = last;
    // The commit that was confirmed opens: the notes then say nothing that the confirmation didn't. Any other one asks.
    const shown = pull.headSha;
    if (shown ? last.sha === shown : !notes.length) return onEdit(path);
    const other = `The folder is at commit ${last.sha?.slice(0, 7) ?? "unknown"}, not ${shown?.slice(0, 7)}, which was shown before. Nothing has been installed or run yet.`;
    setPhase({ kind: "changed", path, notes: notes.length ? notes : [other] });
  };

  const title = link.pr ? `Open pull request #${link.pr}` : "Open a branch";
  return (
    <Dialog label={title} top={120} width={520} testId="open-pull" onClose={onClose}>
      <h2>{title}</h2>
      {phase.kind === "asking" ? (
        <p className="st-line st-muted" role="status">
          <Swirl />
          Asking GitHub about it
        </p>
      ) : phase.kind === "problem" ? (
        <>
          <p role="alert">{phase.message}</p>
          {phase.signIn ? (
            <GithubSignIn pollMs={pollMs} onSignedIn={again} onUnavailable={(message) => setPhase({ kind: "problem", message, signIn: false, again: false })} />
          ) : null}
        </>
      ) : phase.kind === "confirm" ? (
        <Facts pull={phase.pull} />
      ) : phase.kind === "working" ? (
        <>
          <p className="st-line" role="status">
            <Swirl />
            {phase.text}
          </p>
          {phase.percent === undefined ? null : (
            <div className="up-bar" role="progressbar" aria-label="Downloaded" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(phase.percent)}>
              <i style={{ width: `${phase.percent}%` }} />
            </div>
          )}
        </>
      ) : (
        <div role="alert" className="hm-step">
          {phase.notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </div>
      )}
      <div className="st-line hm-foot">
        <span className="grow" />
        <button type="button" className="st-btn" ref={cancel} aria-describedby={kind === "confirm" ? "hm-pull-runs" : undefined} onClick={onClose}>
          {phase.kind === "problem" ? "Close" : "Cancel"}
        </button>
        {phase.kind === "problem" && phase.again ? (
          <button type="button" className="st-btn st-btn--primary" onClick={again}>
            Try again
          </button>
        ) : phase.kind === "confirm" ? (
          <>
            {phase.pull.design ? (
              <button type="button" className="st-btn st-btn--primary" onClick={() => void review(phase.pull)}>
                Review
              </button>
            ) : null}
            <button type="button" className={phase.pull.design ? "st-btn" : "st-btn st-btn--primary"} onClick={() => void edit(phase.pull)}>
              Edit
            </button>
          </>
        ) : phase.kind === "changed" ? (
          <button type="button" className="st-btn st-btn--primary" onClick={() => onEdit(phase.path)}>
            Edit
          </button>
        ) : null}
      </div>
    </Dialog>
  );
}

function Facts({ pull }: { pull: PullDescription }) {
  const from = pull.headRepo ?? "a fork that was deleted";
  return (
    <>
      {pull.title ? <p className="hm-pull-title">{pull.title}</p> : null}
      <dl className="hm-facts">
        <dt>Made by</dt>
        <dd>{pull.author ?? "Unknown"}</dd>
        <dt>Repository</dt>
        <dd>{pull.fullName}</dd>
        <dt>Branch</dt>
        <dd>{pull.branch ?? "Unknown"}</dd>
        <dt>Fork</dt>
        <dd>{pull.fork ? `Yes, the code comes from ${from}` : "No"}</dd>
      </dl>
      {pull.state === "merged" || pull.state === "closed" ? <p>This pull request is already {pull.state}.</p> : null}
      {pull.moved ? <p>It has new commits since the link was made. Inspa gets the newest one.</p> : null}
      {pull.fork && !pull.canPush ? <p>Inspa can&apos;t add to this fork. What you send from here goes on a new branch of {pull.fullName}.</p> : null}
      {pull.design ? <p>Review shows the design&apos;s pages to look at and click through. It doesn&apos;t need the project.</p> : null}
      <p id="hm-pull-runs">
        Edit downloads this project and runs its code on your computer. Only press it if you trust {pull.fork ? "the person who made it" : "this project"}.
      </p>
    </>
  );
}
