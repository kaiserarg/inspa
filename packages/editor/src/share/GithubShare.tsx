/**
 * Share, with the design kept in the project's own GitHub, beside its pull request. Nothing here needs Inspa Cloud. The
 * repository, and who can see it, is on screen before anything is sent, and only that is sent to.
 */
import { useEffect, useState, type FormEvent } from "react";
import type { GithubShare as Github, SharePage, ShareState } from "@inspa/protocol";
import { useStore } from "zustand";
import { relativeTime } from "../history/turns.js";
import { useCommands, useSession, useViewApi, type ShareCommands } from "../stores.js";
import { toast } from "../surfaces/toasts.js";
import { Head, LeftOut, LinkRows, PlaceChoice, Problem, Update, usePagePick, WhatPeopleSee } from "./parts.js";
import { copyLink, sendToGithub, shareStore, whyNot } from "./store.js";

export function GithubShare({ cmd, state }: { cmd: ShareCommands; state: ShareState }) {
  const view = useViewApi();
  const { error, leftOut } = useStore(shareStore);
  const design = useSession((s) => s.designs?.designs.find((d) => d.slug === s.designs?.open)?.name);
  const [now, setNow] = useState<Github | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    cmd.github().then(
      (g) => gone || setNow(g),
      (e: unknown) => gone || setFailed(whyNot(e)),
    );
    return () => {
      gone = true;
    };
  }, [cmd]);
  const title = (design ?? state.project).slice(0, 100);
  const { to, pr, link } = now ?? {};
  const send = (pages: SharePage[], note = "") => {
    if (!to || !pr) return;
    const shown = { repo: to.repo, visibility: to.visibility };
    const opts = { pages, title, pullRequest: pr.number, to: shown, ...(note ? { note } : {}) };
    void sendToGithub(cmd, opts, !link, () => view.getState().popover === "share");
  };
  return (
    <>
      <Head title={`Share ${title}`} />
      <Problem>{failed ?? error}</Problem>
      <LeftOut pages={leftOut} where="in the link" />
      <div className="sh-body">
        <PlaceChoice cmd={cmd} state={state} />
        {now || failed ? null : (
          <p className="ds-quiet" role="status">
            Looking on GitHub…
          </p>
        )}
        {now?.problem ? <p data-testid="share-github-problem">{now.problem}</p> : null}
        {now && !now.problem && to && pr && link ? (
          <Sent cmd={cmd} state={state} pr={pr} to={to} link={link} onSend={send} onRemoved={setNow} setFailed={setFailed} />
        ) : null}
        {now && !now.problem && to && pr?.open && !link ? <New state={state} pr={pr} to={to} onSend={send} /> : null}
        {now && !now.problem && !pr?.open ? <NeedsPullRequest closed={pr?.number} only={!!state.githubOnly} /> : null}
      </div>
      {state.githubOnly ? <Earlier state={state} /> : null}
    </>
  );
}

/** What was made on Inspa Cloud before the project allowed GitHub only. */
function Earlier({ state: { account, links, problem } }: { state: ShareState }) {
  if (!account || !(links.length || problem)) return null;
  return (
    <section aria-label="Earlier links on Inspa Cloud" data-testid="share-earlier">
      <div className="sh-body">
        <div className="ds-lab">Earlier links on Inspa Cloud</div>
      </div>
      <Problem>{problem}</Problem>
      <LinkRows links={links} />
    </section>
  );
}

type Pr = NonNullable<Github["pr"]>;
type To = NonNullable<Github["to"]>;

function Where({ pr, to }: { pr: Pr; to: To }) {
  return (
    <div className="sh-note" data-testid="share-github-where">
      <span>
        {"It goes with "}
        <a href={pr.url} target="_blank" rel="noreferrer" title="Open it on GitHub">{`pull request ${pr.number}`}</a>
        {` in ${to.repo}.`}
      </span>
      {to.notice ? <b>{to.notice}</b> : null}
    </div>
  );
}

function New({ state, pr, to, onSend }: { state: ShareState; pr: Pr; to: To; onSend: (pages: SharePage[]) => void }) {
  const { chosen, field, none } = usePagePick();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (chosen.length) onSend(chosen);
  };
  return (
    <form className="sh-form" onSubmit={submit}>
      <Where pr={pr} to={to} />
      {field}
      <WhatPeopleSee state={state} />
      <button type="submit" className="ip-kit-btn ip-kit-btn--primary sh-wide" disabled={!chosen.length} data-testid="share-create">
        Create link
      </button>
      {none}
    </form>
  );
}

function Sent({
  cmd,
  state,
  pr,
  to,
  link,
  onSend,
  onRemoved,
  setFailed,
}: {
  cmd: ShareCommands;
  state: ShareState;
  pr: Pr;
  to: To;
  link: NonNullable<Github["link"]>;
  onSend: (pages: SharePage[], note: string) => void;
  onRemoved: (now: Github) => void;
  setFailed: (why: string | null) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const remove = async () => {
    setRemoving(true);
    setFailed(null);
    try {
      const now = await cmd.removeGithub(pr.number);
      shareStore.setState({ leftOut: [], error: null });
      toast("Deleted the link");
      onRemoved(now);
    } catch (e) {
      setFailed(whyNot(e));
      setRemoving(false);
    }
  };
  return (
    <>
      <div className="sh-url">
        <a href={link.url} target="_blank" rel="noreferrer" title="Open it in your browser" data-testid="share-url">
          {link.url.replace(/^https?:\/\//, "")}
        </a>
        <button type="button" className="ip-kit-btn ip-kit-btn--primary" onClick={() => void copyLink(link.url)} data-testid="share-copy">
          Copy link
        </button>
      </div>
      <p className="ds-quiet">{`Version ${link.version} · updated ${relativeTime(link.updatedAt)}`}</p>
      <Where pr={pr} to={to} />
      {pr.open ? (
        <>
          <WhatPeopleSee state={state} />
          <Update has={link.pages} onSend={onSend} />
        </>
      ) : null}
      {asking ? (
        <div className="sh-line">
          <span className="ds-quiet">The design is taken out of the repository. GitHub can keep a copy for a while.</span>
          <button type="button" className="ds-ghost" disabled={removing} onClick={() => setAsking(false)}>
            Cancel
          </button>
          <button type="button" className="ds-ghost" data-danger="" disabled={removing} onClick={() => void remove()} data-testid="share-delete-yes">
            Delete
          </button>
        </div>
      ) : (
        <div className="sh-line">
          <button type="button" className="ds-ghost" data-danger="" onClick={() => setAsking(true)} data-testid="share-delete">
            Delete link
          </button>
        </div>
      )}
    </>
  );
}

/** `closed`: the number of the one it had. */
function NeedsPullRequest({ closed, only }: { closed: number | undefined; only: boolean }) {
  const { loadHandoff } = useCommands();
  const view = useViewApi();
  const ready = useSession((s) => s.handoff.ready);
  const available = useSession((s) => s.handoff.available);
  const [engineers, setEngineers] = useState(false);
  useEffect(() => {
    loadHandoff?.().then(
      (h) => setEngineers(!!h.engineers),
      () => undefined,
    );
  }, [loadHandoff]);
  // An HTML/CSS project is handed to its engineers another way.
  if (engineers || !loadHandoff || !available)
    return (
      <p data-testid="share-needs-pr">
        {`A design on GitHub goes with a pull request, and this project can't have one in Inspa${only ? ", so it can't be shared here" : ""}.`}
        {only ? null : " Choose Inspa Cloud to share it."}
      </p>
    );
  const create = () => {
    // Focus comes back to the button when the sheet closes.
    document.querySelector<HTMLElement>('[data-testid="editor-share"]')?.focus();
    view.getState().openSheet("handoff");
  };
  return (
    <>
      <p data-testid="share-needs-pr">
        {closed
          ? `Pull request ${closed} is closed. To share this design, create a new one.`
          : "On GitHub, a design goes with its pull request. Create that first, then share."}
      </p>
      {ready ? (
        <button type="button" className="ip-kit-btn ip-kit-btn--primary sh-wide" onClick={create} data-testid="share-create-pr">
          Create a pull request
        </button>
      ) : (
        <p className="ds-quiet">There are no changes to put in a pull request yet.</p>
      )}
    </>
  );
}
