/**
 * Open a repo (#1472): from the empty launcher to a project from GitHub, with no terminal.
 * Sign in (GitHub's device flow: a short code typed on github.com), search the projects the account can read,
 * pick one, watch it download, and the shell's set-up steps take over.
 *
 * What the designer sees, by state:
 * - GitHub sign-in is not set up in this build: one sentence saying so. Open a folder (the screen above) still works.
 * - Signed out (./GithubSignIn.tsx): **Open a repo** starts a sign-in and shows the code with **Copy code** and **Open GitHub**. The screen
 *   asks the launcher every {@link POLL_MS} until the code was entered, ran out of time or was refused; each has its
 *   own sentence, and **Cancel** stops waiting.
 * - Signed in (also when the launcher starts signed in): the list at once, most recently pushed first, with a search
 *   field. Up and Down move through the list from the field and Enter opens the marked project. A private project and
 *   an organisation's project look like any other.
 * - Picking a project: one line that says what the download is doing, a bar when git says how far it is, and **Cancel**,
 *   which removes what was downloaded and returns to the list. A project that is already on this computer is opened,
 *   not downloaded again. Then `open(path)`: the set-up steps and the editor are the shell's job.
 *
 * Every failure is the sentence the route sent (./client.ts). The token never reaches this page; the code typed on
 * GitHub lives in this component's state only while it is on screen and is dropped the moment the sign-in ends.
 */
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useLauncher } from "../context.js";
import { cloneStream, request, RepoRequestError, type GithubStatus, type Repo, type RepoPage } from "./client.js";
import { GithubSignIn, POLL_MS } from "./GithubSignIn.js";
import "./open-repo.css";

export const SEARCH_DELAY_MS = 250;

const LOGIN = "/api/launcher/github/login";
const LOGOUT = "/api/launcher/github/logout";
const REPOS = "/api/launcher/repos";
const CLONE = "/api/launcher/clone";

const INTERRUPTED = "The download was interrupted. Try again.";
const STOPPED = "You stopped the download.";

const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** "2 days ago", "yesterday", "just now": how long ago `iso` was, in words. */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (!Number.isFinite(seconds)) return "";
  for (const [unit, size] of UNITS) {
    if (seconds >= size) return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(-Math.floor(seconds / size), unit);
  }
  return "just now";
}

type Phase =
  | { kind: "checking" }
  /** GitHub sign-in is not part of this build. */
  | { kind: "unavailable"; message: string }
  /** The launcher did not answer the first question. */
  | { kind: "problem"; message: string }
  | { kind: "signed-out"; note?: string; failed?: boolean; focus?: boolean }
  | { kind: "list"; login: string | null }
  | { kind: "cloning"; login: string | null; repo: Repo; text: string; percent?: number; stopping?: boolean };

interface Listing {
  repos: Repo[];
  page: number;
  hasMore: boolean;
  /** The search these repos answer. */
  q: string;
}

const sentence = (e: unknown) => (e instanceof Error ? e.message : String(e));
const signedOut = (e: unknown) => e instanceof RepoRequestError && (e.status === 401 || e.code === "signed-out");

export function OpenRepo({ pollMs = POLL_MS, searchDelayMs = SEARCH_DELAY_MS }: { pollMs?: number; searchDelayMs?: number }) {
  const { open } = useLauncher();
  const [phase, setPhase] = useState<Phase>({ kind: "checking" });
  const [attempt, setAttempt] = useState(0);

  // The list
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [listError, setListError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const kind = phase.kind;
  const search = useRef<HTMLInputElement>(null);
  const moving = useRef<HTMLParagraphElement>(null);
  /** Set by something the person did here, so focus follows the change; never on the first draw. */
  const follow = useRef(false);
  const stopping = useRef(false);
  const listId = useId();

  /** GitHub no longer accepts the sign-in: back to the start, with the route's sentence. */
  const toSignedOut = useCallback((message: string) => {
    setListing(null);
    setPhase({ kind: "signed-out", note: message, failed: true, focus: true });
  }, []);

  // Is anyone signed in? Asked once, and again from Try again.
  useEffect(() => {
    let live = true;
    request<GithubStatus>("GET", LOGIN).then(
      (s) => {
        if (!live) return;
        setPhase(s?.signedIn ? { kind: "list", login: s.login } : { kind: "signed-out" });
      },
      (e: unknown) => {
        if (!live) return;
        setPhase(
          e instanceof RepoRequestError && e.code === "not-configured"
            ? { kind: "unavailable", message: e.message }
            : { kind: "problem", message: sentence(e) },
        );
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  // Typing waits a moment before it asks.
  useEffect(() => {
    const next = typed.trim();
    if (next === query) return;
    const timer = setTimeout(() => setQuery(next), searchDelayMs);
    return () => clearTimeout(timer);
  }, [typed, query, searchDelayMs]);

  // The first page of the list, for the search as it stands.
  useEffect(() => {
    if (kind !== "list") return;
    let live = true;
    setLoading(true);
    request<RepoPage>("GET", `${REPOS}?q=${encodeURIComponent(query)}&page=1`).then(
      (got) => {
        if (!live) return;
        setListing({ repos: Array.isArray(got?.repos) ? got.repos : [], page: 1, hasMore: got?.hasMore === true, q: query });
        setActive(0);
        setLoading(false);
      },
      (e: unknown) => {
        if (!live) return;
        setLoading(false);
        if (signedOut(e)) toSignedOut(sentence(e));
        else setListError(sentence(e));
      },
    );
    return () => {
      live = false;
    };
  }, [kind, query, reload, toSignedOut]);

  // The content changed under the reader because of something they did: put focus where they go on.
  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    if (kind === "list") search.current?.focus();
    else if (kind === "cloning") moving.current?.focus();
  }, [kind]);

  const signOut = async () => {
    try {
      await request("POST", LOGOUT);
      setListing(null);
      setTyped("");
      setQuery("");
      setNote(null);
      setListError(null);
      setPhase({ kind: "signed-out", note: "Signed out of GitHub on this computer.", focus: true });
    } catch (e) {
      setListError(sentence(e));
    }
  };

  const more = async () => {
    if (!listing || loading) return;
    setLoading(true);
    try {
      const got = await request<RepoPage>("GET", `${REPOS}?q=${encodeURIComponent(listing.q)}&page=${listing.page + 1}`);
      setListing((now) => {
        if (!now || now.q !== listing.q || now.page !== listing.page) return now; // the search moved on meanwhile
        const have = new Set(now.repos.map((r) => r.fullName));
        return {
          ...now,
          repos: [...now.repos, ...(Array.isArray(got?.repos) ? got.repos : []).filter((r) => !have.has(r.fullName))],
          page: now.page + 1,
          hasMore: got?.hasMore === true,
        };
      });
      setListError(null);
    } catch (e) {
      if (signedOut(e)) toSignedOut(sentence(e));
      else setListError(sentence(e));
    } finally {
      setLoading(false);
    }
  };

  const pick = async (repo: Repo) => {
    if (phase.kind !== "list") return;
    const login = phase.login;
    const back = (change: () => void) => {
      follow.current = true;
      change();
      setPhase({ kind: "list", login });
      setReload((n) => n + 1); // what is on this computer may have changed
    };
    stopping.current = false;
    follow.current = true;
    setNote(null);
    setListError(null);
    setPhase({ kind: "cloning", login, repo, text: repo.cloned ? "Opening" : "Getting ready" });
    try {
      const last = await cloneStream(repo.fullName, (step) => {
        if (step.phase === "done" || step.phase === "failed") return;
        setPhase((p) => (p.kind === "cloning" && !p.stopping ? { ...p, text: step.text, percent: step.percent } : p));
      });
      if (closed.current) return;
      if (last?.phase === "done" && last.path) {
        const path = last.path;
        back(() => {});
        open(path);
      } else if (stopping.current || last?.error === "cancelled") back(() => setNote(last?.message ?? STOPPED));
      else back(() => setListError(last?.message ?? last?.text ?? INTERRUPTED));
    } catch (e) {
      if (closed.current) return;
      if (signedOut(e)) toSignedOut(sentence(e));
      else back(() => setListError(sentence(e)));
    }
  };

  // Closed while it downloads: it stops, and nothing opens by itself later.
  const cloning = useRef<string | null>(null);
  cloning.current = phase.kind === "cloning" ? phase.repo.fullName : null;
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      if (cloning.current) void request("DELETE", CLONE, { fullName: cloning.current }).catch(() => undefined);
    };
  }, []);

  const stopClone = async () => {
    if (phase.kind !== "cloning" || phase.stopping) return;
    stopping.current = true;
    setPhase({ ...phase, stopping: true, text: "Stopping", percent: undefined });
    try {
      // The launcher stops git and removes what it wrote; the stream then ends and `pick` returns to the list.
      await request("DELETE", CLONE, { fullName: phase.repo.fullName });
    } catch (e) {
      stopping.current = false;
      const message = sentence(e);
      setPhase((p) => (p.kind === "cloning" ? { ...p, stopping: false, text: message } : p));
    }
  };

  const repos = listing?.repos ?? [];
  const optionId = (index: number) => `${listId}-option-${index}`;
  const move = (to: number) => {
    if (!repos.length) return;
    const next = Math.max(0, Math.min(repos.length - 1, to));
    setActive(next);
    document.getElementById(optionId(next))?.scrollIntoView?.({ block: "nearest" });
  };
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") move(active + 1);
    else if (e.key === "ArrowUp") move(active - 1);
    else if (e.key === "Home" && repos.length && !typed) move(0);
    else if (e.key === "End" && repos.length && !typed) move(repos.length - 1);
    else if (e.key === "Enter") {
      // Only what is on screen for the search as typed: not a list that a newer search is about to replace.
      const repo = repos[active];
      if (repo && !loading && typed.trim() === listing?.q) void pick(repo);
    } else if (e.key === "Escape" && typed) setTyped("");
    else return;
    e.preventDefault();
  };

  if (phase.kind === "checking") return null;

  return (
    <div className="ipl-open-repo" data-testid="open-repo" data-state={phase.kind}>
      {phase.kind === "unavailable" ? (
        <p className="ipl-open-repo-line" data-testid="open-repo-unavailable">
          {phase.message} You can still open a project from this computer.
        </p>
      ) : null}

      {phase.kind === "problem" ? (
        <div className="ipl-open-repo-row">
          <p className="ipl-open-repo-line" role="status">
            {phase.message}
          </p>
          <button type="button" className="st-btn" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : null}

      {phase.kind === "signed-out" ? (
        <GithubSignIn
          line="Sign in to GitHub and choose a project to download."
          note={phase.note}
          failed={phase.failed}
          focus={phase.focus}
          pollMs={pollMs}
          onSignedIn={(login) => {
            follow.current = true;
            setPhase({ kind: "list", login });
          }}
          onUnavailable={(message) => setPhase({ kind: "unavailable", message })}
        />
      ) : null}

      {phase.kind === "list" ? (
        <>
          <div className="ipl-open-repo-row">
            <p className="ipl-open-repo-line" data-testid="open-repo-account">
              {phase.login ? `Signed in to GitHub as ${phase.login}.` : "Signed in to GitHub."}
            </p>
            <button type="button" className="ip-link-btn ipl-open-repo-signout" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
          <input
            ref={search}
            className="st-in"
            type="text"
            role="combobox"
            aria-label="Search your projects on GitHub"
            aria-expanded={repos.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={repos[active] ? optionId(active) : undefined}
            placeholder="Search your projects"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setListError(null); // a new search is a new try
            }}
            onKeyDown={onSearchKey}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          {note ? (
            <p className="ipl-open-repo-note" role="status" data-testid="open-repo-note">
              {note}
            </p>
          ) : null}
          {listError ? (
            <p className="ipl-open-repo-failure" role="alert" data-testid="open-repo-error">
              {listError}
            </p>
          ) : null}
          <ul className="ipl-open-repo-list" id={listId} role="listbox" aria-label="Your projects on GitHub" aria-busy={loading} data-testid="open-repo-list">
            {repos.map((repo, index) => {
              const pushed = repo.pushedAt ? timeAgo(repo.pushedAt) : "";
              const meta = [repo.description, pushed ? `Changed ${pushed}` : "", repo.cloned ? "On this computer" : ""].filter(Boolean).join(" · ");
              return (
                // Keyboard: the search field above owns the list (Up, Down, Enter), as in any combobox.
                <li
                  key={repo.fullName}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  className="ipl-open-repo-option"
                  data-testid="open-repo-option"
                  onMouseMove={() => index !== active && setActive(index)}
                  onClick={() => void pick(repo)}
                >
                  <span className="ipl-open-repo-name">{repo.fullName}</span>
                  {meta ? <span className="ipl-open-repo-meta">{meta}</span> : null}
                </li>
              );
            })}
          </ul>
          {listing && repos.length === 0 && !listError ? (
            <p className="ipl-open-repo-note" role="status" data-testid="open-repo-empty">
              {listing.q ? `No GitHub projects match "${listing.q}".` : "This GitHub account has no projects yet."}
            </p>
          ) : null}
          {!listing && loading ? (
            <p className="ipl-open-repo-note" role="status">
              Loading your projects
            </p>
          ) : null}
          {listing?.hasMore ? (
            <div className="ipl-open-repo-actions">
              <button type="button" className="st-btn" disabled={loading} onClick={() => void more()}>
                Show more
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {phase.kind === "cloning" ? (
        <div className="ipl-open-repo-clone" data-testid="open-repo-clone">
          <h3 className="ipl-open-repo-step">{phase.repo.cloned ? `Opening ${phase.repo.fullName}` : `Downloading ${phase.repo.fullName}`}</h3>
          <p className="ipl-open-repo-link">{phase.repo.path}</p>
          <p className="ipl-open-repo-waiting" role="status" tabIndex={-1} ref={moving} data-testid="open-repo-progress">
            <span className="ip-live" data-state="busy" aria-hidden="true" />
            <span>{phase.text}</span>
          </p>
          {phase.percent !== undefined ? (
            <div
              className="ipl-open-repo-bar"
              role="progressbar"
              aria-label="Download"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(phase.percent)}
            >
              <span style={{ transform: `scaleX(${Math.max(0, Math.min(100, phase.percent)) / 100})` }} />
            </div>
          ) : null}
          <div className="ipl-open-repo-actions">
            <button type="button" className="st-btn st-btn--ghost" disabled={phase.stopping} onClick={() => void stopClone()}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
