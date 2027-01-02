/**
 * Signing in to GitHub from Inspa's window (the device flow): a button, then a short code to enter on github.com with
 * **Copy code** and **Open GitHub**. It asks the launcher every {@link POLL_MS} until the code was entered, ran out of
 * time or was refused; each has its own sentence, and **Cancel** stops waiting.
 */
import { useEffect, useRef, useState } from "react";
import { request, RepoRequestError, type DeviceCode, type GithubStatus } from "./client.js";
import "./open-repo.css";

export const POLL_MS = 2000;

const LOGIN = "/api/launcher/github/login";
const WAITING = "Enter the code on GitHub to continue.";
const SIGN_IN_STOPPED = "You stopped signing in.";
const SIGN_IN_ENDED = "Sign-in didn't finish. Start again to get a new code.";

type Phase = { kind: "start"; note?: string; failed?: boolean; busy?: boolean } | { kind: "code"; userCode: string; verificationUri: string; notice?: string };

const sentence = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function GithubSignIn({
  line,
  note,
  failed,
  focus = false,
  pollMs = POLL_MS,
  login = LOGIN,
  onSignedIn,
  onUnavailable,
}: {
  /** What signing in is for. */
  line?: string;
  /** What is said before the first try. */
  note?: string;
  failed?: boolean;
  /** Something the person did brought them here: the button takes the focus. */
  focus?: boolean;
  pollMs?: number;
  /** Where this page's server has the sign-in. */
  login?: string;
  onSignedIn: (login: string | null) => void;
  /** GitHub sign-in is not part of this build. */
  onUnavailable: (message: string) => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "start", note, failed });
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const follow = useRef(focus);
  const signedIn = useRef(onSignedIn);
  signedIn.current = onSignedIn;
  const { kind } = phase;

  // Ask until signed in, refused or out of time. The launcher asks GitHub no more often than GitHub allows, however
  // often it is asked.
  useEffect(() => {
    if (kind !== "code") return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      try {
        const s = await request<GithubStatus>("GET", login);
        if (!live) return;
        // While a new sign-in waits, an account signed in before is still the one that is signed in.
        if (s.signedIn && !s.pending && !s.error) return signedIn.current(s.login);
        if (!s.pending) {
          follow.current = true;
          return setPhase({ kind: "start", note: s.message ?? SIGN_IN_ENDED, failed: true });
        }
        setPhase((p) => (p.kind === "code" && p.notice !== s.message ? { ...p, notice: s.message } : p));
      } catch (e) {
        if (!live) return;
        setPhase((p) => (p.kind === "code" ? { ...p, notice: sentence(e) } : p));
      }
      timer = setTimeout(() => void ask(), pollMs);
    };
    timer = setTimeout(() => void ask(), pollMs);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [kind, pollMs, login]);

  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    if (kind === "code") heading.current?.focus();
    else start.current?.focus();
  }, [kind]);

  const signIn = async () => {
    setPhase({ kind: "start", busy: true });
    setCopied(null);
    try {
      const code = await request<DeviceCode>("POST", login);
      follow.current = true;
      setPhase({ kind: "code", userCode: code.userCode, verificationUri: code.verificationUri });
    } catch (e) {
      if (e instanceof RepoRequestError && e.code === "not-configured") onUnavailable(e.message);
      else setPhase({ kind: "start", note: sentence(e), failed: true });
    }
  };

  const cancel = async () => {
    follow.current = true;
    setPhase({ kind: "start", note: SIGN_IN_STOPPED });
    try {
      await request("DELETE", login);
    } catch {
      /* the launcher forgets a waiting sign-in when it closes; the page has already dropped the code */
    }
  };

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };

  if (phase.kind === "start")
    return (
      <>
        {line ? <p className="ipl-open-repo-line">{line}</p> : null}
        {phase.note ? (
          <p className={phase.failed ? "ipl-open-repo-failure" : "ipl-open-repo-note"} role={phase.failed ? "alert" : "status"} data-testid="open-repo-note">
            {phase.note}
          </p>
        ) : null}
        <div className="ipl-open-repo-actions">
          <button type="button" className="st-btn" ref={start} disabled={phase.busy} onClick={() => void signIn()}>
            Sign in to GitHub
          </button>
          {phase.busy ? (
            <span className="ipl-open-repo-note" role="status">
              Getting a code from GitHub
            </span>
          ) : null}
        </div>
      </>
    );
  return (
    <div className="ipl-open-repo-signin" data-testid="open-repo-signin">
      <h3 className="ipl-open-repo-step" tabIndex={-1} ref={heading}>
        Enter this code on GitHub
      </h3>
      <div className="ipl-open-repo-row">
        <code className="ipl-open-repo-code" data-testid="open-repo-code" aria-label={`Code: ${phase.userCode.split("").join(" ")}`}>
          {phase.userCode}
        </code>
        <button type="button" className="st-btn" onClick={() => void copy(phase.userCode)}>
          Copy code
        </button>
        <span className="ipl-open-repo-note" role="status">
          {copied === "yes" ? "Copied." : copied === "no" ? "Couldn't copy. Select the code and copy it yourself." : ""}
        </span>
      </div>
      <p className="ipl-open-repo-line">
        Sign in on GitHub and enter the code. The address is{" "}
        <span className="ipl-open-repo-link" data-testid="open-repo-link">
          {phase.verificationUri}
        </span>
      </p>
      <p className="ipl-open-repo-waiting" role="status" data-testid="open-repo-waiting">
        <span className="ip-live" data-state="busy" aria-hidden="true" />
        <span>{phase.notice ?? WAITING}</span>
      </p>
      <div className="ipl-open-repo-actions">
        <a className="st-btn st-btn--primary" href={phase.verificationUri} target="_blank" rel="noreferrer">
          Open GitHub
        </a>
        <button type="button" className="st-btn st-btn--ghost" onClick={() => void cancel()}>
          Cancel
        </button>
      </div>
    </div>
  );
}
