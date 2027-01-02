/**
 * The comments of reviewer mode as a list beside the canvas: what is on the pull request and the person's drafts, what
 * they think of this version, and Send, which first shows everything that goes.
 *
 * What comes from GitHub is a stranger's text, and only ever shown as text.
 */
import { type OutgoingComments, type OutgoingVerdict, type Verdict, placeWords, VERDICTS } from "@inspa/protocol";
import { type ReactNode, useEffect, useRef } from "react";
import { age } from "../../people/mentions.js";
import { useViewApi } from "../../stores.js";
import { type Numbered } from "./places.js";
import { useNumbered } from "./Pins.js";
import { useComments, useCommentsApi } from "./store.js";

/** Signing in to GitHub, which calls `done` afterwards. */
export type SignIn = (done: () => void) => ReactNode;

export function CommentsPanel({ version, signIn }: { version: number; signIn: SignIn }) {
  const api = useCommentsApi();
  const send = useComments((s) => s.send);
  const problem = useComments((s) => s.problem);
  return (
    <aside className="rv-panel" aria-label="Comments" data-testid="reviewer-comments">
      <header>
        <h2>{send && send !== "looking" ? "Send to GitHub" : "Comments"}</h2>
        <button type="button" className="ed-tool ed-back" aria-label="Close comments" data-testid="reviewer-comments-close" onClick={api.toggle}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </header>
      {problem?.signIn ? (
        <div className="rv-panel-list">
          <p role="alert">{problem.message}</p>
          {signIn(() => void api.load().then(api.look))}
          <button type="button" className="st-btn st-btn--ghost" onClick={api.back}>
            Back
          </button>
        </div>
      ) : send && send !== "looking" ? (
        <Outgoing out={send.out} busy={send.busy} />
      ) : (
        <List version={version} />
      )}
    </aside>
  );
}

function List({ version }: { version: number }) {
  const api = useCommentsApi();
  const all = useNumbered();
  const on = useComments((s) => s.on);
  const drafts = useComments((s) => s.drafts);
  const verdict = useComments((s) => s.verdict);
  const looking = useComments((s) => s.send === "looking");
  const problem = useComments((s) => s.problem);
  const unsaved = useComments((s) => s.unsaved);
  const sent = useComments((s) => s.sent);
  const verdicts = on?.remarks.filter((r) => !r.place && r.verdict) ?? [];
  const waiting = drafts.filter((d) => d.text.trim()).length;
  return (
    <>
      <div className="rv-panel-list">
        {on?.error && <p role="status">{on.error}</p>}
        {!all.length && !verdicts.length && <p>Press Comment, then point at a part of a page.</p>}
        <ol>
          {all.map((c) => (
            <Item key={c.id} c={c} version={version} />
          ))}
        </ol>
        {verdicts.map((r) => (
          <p key={r.id} className="rv-said" data-testid="reviewer-said">
            <b>{r.author}</b> {VERDICTS[r.verdict!]}, version {r.version}
            <time dateTime={r.at}>{age(r.at)}</time>
          </p>
        ))}
      </div>
      <footer>
        <fieldset>
          <legend>Version {version}</legend>
          {(Object.keys(VERDICTS) as Verdict[]).map((is) => (
            <button
              key={is}
              type="button"
              className="st-btn"
              aria-pressed={verdict?.is === is}
              disabled={verdict?.tried}
              data-testid={`reviewer-verdict-${is}`}
              onClick={() => api.judge(verdict?.is === is ? null : is)}
            >
              {VERDICTS[is]}
            </button>
          ))}
        </fieldset>
        {unsaved && (
          <p role="alert" className="rv-bad">
            {unsaved}
          </p>
        )}
        {problem && (
          <p role="alert" className="rv-bad">
            {problem.message}
          </p>
        )}
        <p role="status">{sent ? "Sent to GitHub." : ""}</p>
        <div className="rv-row">
          {on?.url && (
            <a href={on.url} target="_blank" rel="noreferrer">
              Pull request {on.number}
            </a>
          )}
          <button
            type="button"
            className="st-btn st-btn--primary"
            disabled={looking || (!waiting && !verdict)}
            data-testid="reviewer-send"
            onClick={() => void api.look()}
          >
            Send
          </button>
        </div>
      </footer>
    </>
  );
}

function Item({ c, version }: { c: Numbered; version: number }) {
  const api = useCommentsApi();
  const view = useViewApi();
  const current = useComments((s) => s.current === c.id);
  const item = useRef<HTMLLIElement>(null);
  const words = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!current) return;
    item.current?.scrollIntoView({ block: "nearest" });
    words.current?.focus({ preventScroll: true });
  }, [current]);
  const of = (c.draft ?? c.remark).version;
  const where = placeWords(c.place);
  return (
    <li ref={item} data-current={current ? "" : undefined} data-testid="reviewer-comment">
      <button
        type="button"
        className="rv-where"
        disabled={!c.page}
        aria-label={`Comment ${c.n}, show ${where}`}
        onClick={() => {
          view.getState().focusFrame(c.page!.id);
          api.choose(c.id);
        }}
      >
        <span className="v-pin v-pin--sm" data-draft={c.draft ? "" : undefined} aria-hidden="true">
          {c.n}
        </span>
        <span>{where}</span>
      </button>
      {!c.page && <small>That page isn't in this version.</small>}
      {of !== version && <small>On version {of}</small>}
      {c.remark ? (
        <>
          <p className="rv-words">{c.remark.text}</p>
          <small>
            {c.remark.author}
            <time dateTime={c.remark.at}>{age(c.remark.at)}</time>
            {c.remark.url && (
              <a href={c.remark.url} target="_blank" rel="noreferrer">
                On GitHub
              </a>
            )}
          </small>
        </>
      ) : (
        <>
          <textarea
            ref={words}
            aria-label={`Comment ${c.n}`}
            placeholder="What should be different?"
            rows={3}
            maxLength={4000}
            readOnly={c.draft.tried}
            value={c.draft.text}
            data-testid="reviewer-words"
            onChange={(e) => api.write(c.id, e.target.value)}
          />
          <small>
            {c.draft.tried ? "This may be on GitHub already. Send finds out." : "Not sent yet"}
            <button type="button" onClick={() => api.remove(c.id)}>
              Remove
            </button>
          </small>
        </>
      )}
    </li>
  );
}

const SEEN_BY: Partial<Record<OutgoingComments["visibility"], string>> = {
  public: "It is public, so anyone can read them there.",
  internal: "Everyone in the company that owns it can read them there.",
  unknown: "Inspa couldn't check who can read them there.",
};

/** What it does on GitHub. */
const REVIEWS: Record<Verdict, string> = {
  good: "This goes as a review. GitHub counts it as your approval of this pull request's code.",
  changes: "This goes as a review. It can hold up merging this pull request.",
};
const COMMENTS: Record<Extract<OutgoingVerdict, { how: "comment" }>["why"], string> = {
  newer: "This goes as a comment and not as a review, because there is a newer version of the design.",
  changed: "This goes as a comment and not as a review, because the pull request's code has changed since this design was sent.",
  unknown: "This goes as a comment and not as a review, because Inspa can't tell if the pull request's code is what you see here.",
};

/** Everything that goes, before it does. */
function Outgoing({ out, busy }: { out: OutgoingComments; busy: boolean }) {
  const api = useCommentsApi();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  return (
    <>
      <div className="rv-panel-list" data-testid="reviewer-outgoing">
        <p>
          These go to pull request {out.number} of <b>{out.repo}</b> as <b>{out.as}</b>. {SEEN_BY[out.visibility]}
        </p>
        <ol>
          {out.comments.map((c) => (
            <li key={c.id}>
              <small>{c.where}</small>
              <p className="rv-words">{c.text}</p>
            </li>
          ))}
          {out.verdict && (
            <li>
              <p className="rv-words">{out.verdict.text}</p>
              <small>
                {out.verdict.how === "review" ? `${REVIEWS[out.verdict.is]} If GitHub doesn't allow you one, it goes as a comment.` : COMMENTS[out.verdict.why]}
              </small>
            </li>
          )}
        </ol>
        {out.comments.length > 0 && <p>The place of each pin goes along, so that it shows in Inspa. GitHub's page hides it.</p>}
      </div>
      <footer>
        <div className="rv-row">
          <button ref={back} type="button" className="st-btn st-btn--ghost" disabled={busy} onClick={api.back}>
            Back
          </button>
          <button type="button" className="st-btn st-btn--primary" disabled={busy} data-testid="reviewer-send-yes" onClick={() => void api.send()}>
            {busy ? "Sending" : "Send to GitHub"}
          </button>
        </div>
      </footer>
    </>
  );
}
