/**
 * What the Share button opens: the project's links on Inspa Cloud. Making one, keeping it up to date, and reading and
 * answering what people wrote on it, which can go into the chat as the next thing to do.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ABOUT_MAX, LINK_PASSWORD_MIN, type LinkComment, type SharedLink, type SharedLinkDetail, type ShareState } from "@inspa/protocol";
import { useStore } from "zustand";
import { compose } from "../composer/compose.js";
import { Seg } from "../designs/Seg.js";
import { relativeTime } from "../history/turns.js";
import { Swirl } from "../icons.js";
import { openOutside } from "../openOutside.js";
import { goToPage } from "../runs/RunBlast.js";
import { useCommands, useDoc, useSession, useViewApi, type LinkChange, type ShareCommands } from "../stores.js";
import { toast } from "../surfaces/toasts.js";
import { askAbout, askedStore, forget, workedOn } from "./askComments.js";
import { newsStore, watchComments } from "./news.js";
import { copyLink, holdsAbout, keep, linkPicks, loadShare, makeLink, pageOf, sharePages, shareStore, show, whyNot } from "./store.js";
import "./share.css";

const SIGN_IN_MS = 1500;
const COMMENTS_MS = 15_000;
const plural = (n: number, one: string) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);

export function ShareMenu() {
  const { share: cmd } = useCommands();
  const { state, view, busy } = useStore(shareStore);
  useEffect(() => {
    if (cmd) void loadShare(cmd);
  }, [cmd]);
  if (!cmd || !state) return <p className="ds-quiet">Loading your links…</p>;
  if (busy)
    return (
      <div className="ex-state" role="status" data-testid="share-busy">
        <Swirl />
        <b>{busy}…</b>
        <p className="ds-quiet">This can take a minute. You can close this while it works.</p>
      </div>
    );
  if (!state.account) return <SignIn cmd={cmd} state={state} />;
  if (view.is === "link") return <OneLink key={view.id} cmd={cmd} id={view.id} />;
  if (view.is === "new" || !state.links.length) return <NewLink cmd={cmd} state={state} />;
  return <Links cmd={cmd} state={state} />;
}

function Head({ title, back }: { title: string; back?: boolean }) {
  return (
    <div className="ds-head sh-head">
      {back ? (
        <button type="button" className="ds-ghost sh-back" aria-label="Back to your links" onClick={() => show({ is: "links" })} data-testid="share-back">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9.5 3.5L5 8l4.500 4.500" />
          </svg>
        </button>
      ) : null}
      <b>{title}</b>
    </div>
  );
}

const Problem = ({ children }: { children: ReactNode }) =>
  children ? (
    <p className="ex-error sh-error" role="alert">
      {children}
    </p>
  ) : null;

function SignIn({ cmd, state }: { cmd: ShareCommands; state: ShareState }) {
  const [failed, setFailed] = useState<string | null>(null);
  const { waiting } = state;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void loadShare(cmd), SIGN_IN_MS);
    return () => clearInterval(timer);
  }, [waiting, cmd]);
  const act = async (action: "start" | "cancel") => {
    setFailed(null);
    try {
      const next = await cmd.signIn(action);
      shareStore.setState({ state: next });
      if (next.waiting) openOutside(next.waiting.url);
    } catch (e) {
      setFailed(whyNot(e));
    }
  };
  return (
    <>
      <Head title="Share" />
      <Problem>{failed ?? state.problem}</Problem>
      {waiting ? (
        <div className="sh-body" role="status">
          <p>Approve the sign-in in your browser to continue.</p>
          <div className="ex-acts">
            <button type="button" className="ip-kit-btn" onClick={() => void act("cancel")}>
              Cancel
            </button>
            <a className="ip-kit-btn ip-kit-btn--primary" href={waiting.url} target="_blank" rel="noreferrer" data-testid="share-sign-in-page">
              Open the page again
            </a>
          </div>
        </div>
      ) : (
        <div className="sh-body">
          <p>Send a link to your design. People can click through it and leave comments without an account.</p>
          <p className="ds-quiet">Links are hosted on Inspa Cloud, so you need to sign in once.</p>
          <button type="button" className="ip-kit-btn ip-kit-btn--primary sh-wide" onClick={() => void act("start")} data-testid="share-sign-in">
            Sign in to Inspa Cloud
          </button>
        </div>
      )}
    </>
  );
}

function Links({ cmd, state }: { cmd: ShareCommands; state: ShareState }) {
  const { account, links, problem } = state;
  const fresh = useStore(newsStore, (s) => s.fresh);
  const signOut = () =>
    cmd.signIn("sign-out").then(
      (next) => shareStore.setState({ state: next }),
      (e: unknown) => toast(whyNot(e)),
    );
  return (
    <>
      <Head title="Your links" />
      <Problem>{problem}</Problem>
      <div className="ds-list">
        {links.map((l) => (
          <button key={l.id} type="button" className="ex-row" onClick={() => show({ is: "link", id: l.id })} data-testid="share-link-row">
            <span>
              <b>{l.title}</b>
              <span className="ex-why">{about(l)}</span>
            </span>
            {fresh[l.id] ? <span className="sh-count">New</span> : null}
            {l.changes ? <span className="sh-count">Needs changes</span> : null}
            {l.openComments ? <span className="sh-count">{plural(l.openComments, "comment")}</span> : null}
          </button>
        ))}
      </div>
      <div className="ds-foot sh-foot">
        <button type="button" className="ds-ghost" onClick={() => void signOut()} title={account?.email ?? undefined}>
          Sign out
        </button>
        <button type="button" className="ip-kit-btn ip-kit-btn--primary" onClick={() => show({ is: "new" })} data-testid="share-new">
          New link
        </button>
      </div>
    </>
  );
}

const about = (l: SharedLink) =>
  [
    l.off ? "Off" : l.password ? "With a password" : "Anyone with the link",
    l.views ? `opened by ${plural(l.views, "person").replace("persons", "people")}` : "not opened yet",
    `updated ${relativeTime(l.updatedAt)}`,
  ].join(" · ");

function NewLink({ cmd, state }: { cmd: ShareCommands; state: ShareState }) {
  const view = useViewApi();
  const pages = sharePages(useDoc((s) => s.frames));
  const design = useSession((s) => s.designs?.designs.find((d) => d.slug === s.designs?.open)?.name);
  const error = useStore(shareStore, (s) => s.error);
  const asksAbout = useStore(shareStore, (s) => s.asksAbout);
  const [lookAt, setLookAt] = useState("");
  // The list may not say what a link's own details do: one is read to learn whether to ask.
  const first = state.links[0]?.id;
  useEffect(() => {
    if (first && !shareStore.getState().asksAbout)
      cmd.read(first).then(keep, () => {
        // Not asking is all that a failed look costs.
      });
  }, [cmd, first]);
  const [who, setWho] = useState<"anyone" | "password">("anyone");
  const [password, setPassword] = useState("");
  const [comments, setComments] = useState(true);
  const [which, setWhich] = useState<"all" | "some">("all");
  const [left, setLeft] = useState<readonly string[]>([]);
  const chosen = which === "all" ? pages : pages.filter((p) => !left.includes(p.id));
  const short = who === "password" && password.trim().length < LINK_PASSWORD_MIN;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (short || !chosen.length) return;
    void makeLink(
      cmd,
      {
        pages: chosen.map(({ id: _, ...p }) => p),
        title: (design ?? state.project).slice(0, 100),
        comments,
        ...(who === "password" ? { password: password.trim() } : {}),
        ...(asksAbout && lookAt.trim() ? { about: lookAt.trim() } : {}),
      },
      () => view.getState().popover === "share",
    );
  };
  return (
    <form onSubmit={submit}>
      <Head title={`Share ${design ?? state.project}`} back={state.links.length > 0} />
      <Problem>{error ?? state.problem}</Problem>
      <div className="sh-body">
        <div className="ds-lab">
          Who can open it
          <Seg
            label="Who can open it"
            value={who}
            onPick={setWho}
            options={[
              ["anyone", "Anyone with the link"],
              ["password", "With a password"],
            ]}
          />
          {who === "password" ? (
            <input
              className="ds-in"
              aria-label="Password"
              placeholder={`A password, ${LINK_PASSWORD_MIN} characters or more`}
              autoComplete="off"
              spellCheck={false}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              data-testid="share-password"
            />
          ) : null}
        </div>
        {pages.length > 1 ? (
          <div className="ds-lab">
            Pages
            <Seg
              label="Pages"
              value={which}
              onPick={setWhich}
              options={[
                ["all", `All ${pages.length} pages`],
                ["some", "Choose pages"],
              ]}
            />
            {which === "some" ? (
              <PageList
                pages={pages}
                checked={(id) => !left.includes(id)}
                onCheck={(id, on) => setLeft((l) => (on ? l.filter((x) => x !== id) : [...l, id]))}
              />
            ) : null}
          </div>
        ) : null}
        {asksAbout ? (
          <label className="ds-lab">
            What should people look at? (optional)
            <input
              className="ds-in"
              value={lookAt}
              maxLength={ABOUT_MAX}
              autoComplete="off"
              onChange={(e) => setLookAt(e.target.value)}
              data-testid="share-about"
            />
          </label>
        ) : null}
        <label className="sh-tick">
          <input type="checkbox" checked={comments} onChange={(e) => setComments(e.target.checked)} />
          Allow comments
        </label>
        <div className="sh-note">
          <b>What people see</b>
          {state.buildsWithData
            ? "Your app as it looks now, including data its pages load when they're built. Check for anything private first."
            : "Your app as it looks now. The link can't reach your server, so pages show sample data or stay empty."}
        </div>
        <button type="submit" className="ip-kit-btn ip-kit-btn--primary sh-wide" disabled={short || !chosen.length} data-testid="share-create">
          Create link
        </button>
        {pages.length ? null : <p className="ds-quiet">No pages to share yet.</p>}
      </div>
    </form>
  );
}

function PageList({
  pages,
  checked,
  onCheck,
}: {
  pages: ReturnType<typeof sharePages>;
  checked: (id: string) => boolean;
  onCheck: (id: string, on: boolean) => void;
}) {
  return (
    <div className="ds-pages">
      {pages.map((p) => (
        <label key={p.id}>
          <input type="checkbox" checked={checked(p.id)} onChange={(e) => onCheck(p.id, e.target.checked)} />
          {p.name}
          <span className="ed-mono">{p.route}</span>
        </label>
      ))}
    </div>
  );
}

type Act = (work: Promise<SharedLinkDetail>) => Promise<void>;

function OneLink({ cmd, id }: { cmd: ShareCommands; id: string }) {
  const { link, error, leftOut, state } = useStore(shareStore);
  const [failed, setFailed] = useState<string | null>(null);
  const [tab, setTab] = useState<"comments" | "versions" | "settings">("comments");
  useEffect(() => {
    const read = () =>
      cmd.read(id).then(
        (l) => {
          keep(l);
          setFailed(null);
        },
        (e: unknown) => setFailed(whyNot(e)),
      );
    void read();
    const timer = setInterval(() => void (document.hidden || read()), COMMENTS_MS);
    return () => clearInterval(timer);
  }, [cmd, id]);
  if (!link)
    return (
      <>
        <Head title="Link" back />
        {failed ? <Problem>{failed}</Problem> : <p className="ds-quiet">Opening the link…</p>}
      </>
    );
  const act: Act = (work) =>
    work.then(
      (l) => {
        keep(l);
        setFailed(null);
      },
      (e: unknown) => setFailed(whyNot(e)),
    );
  return (
    <>
      <Head title={link.title} back />
      <Problem>{failed ?? error}</Problem>
      {leftOut.length ? (
        <p className="sh-note sh-left" role="status">
          {`Not in the link: ${leftOut.join(", ")}. ${leftOut.length === 1 ? "That page needs" : "Those pages need"} your app's server.`}
        </p>
      ) : null}
      <div className="sh-body">
        <div className="sh-url" data-off={link.off ? "" : undefined}>
          <a href={link.url} target="_blank" rel="noreferrer" title="Open it in your browser" data-testid="share-url">
            {link.url.replace(/^https?:\/\//, "")}
          </a>
          <button type="button" className="ip-kit-btn ip-kit-btn--primary" onClick={() => void copyLink(link.url)} data-testid="share-copy">
            Copy link
          </button>
        </div>
        <p className="ds-quiet">{about(link)}</p>
        {link.byNameOnly ? (
          <p
            className="ds-quiet"
            data-testid="share-by-name"
          >{`An earlier link: every folder called ${state?.project} lists it, so check it is this project's before you update it.`}</p>
        ) : null}
        <Verdicts link={link} />
        <Update key={link.version} cmd={cmd} link={link} />
        <Seg
          label="About this link"
          value={tab}
          onPick={setTab}
          options={[
            ["comments", link.openComments ? `Comments ${link.openComments}` : "Comments"],
            ["versions", "Versions"],
            ["settings", "Settings"],
          ]}
          testId="share-tabs"
        />
      </div>
      {tab === "comments" ? (
        <Comments link={link} act={act} cmd={cmd} />
      ) : tab === "versions" ? (
        <Versions link={link} act={act} cmd={cmd} />
      ) : (
        <Settings link={link} act={act} cmd={cmd} setFailed={setFailed} />
      )}
    </>
  );
}

function Verdicts({ link }: { link: SharedLinkDetail }) {
  if (!link.verdicts.length) return null;
  return (
    <ul className="sh-verdicts" data-testid="share-verdicts">
      {[true, false].map((good) => {
        const who = link.verdicts.filter((v) => v.good === good);
        if (!who.length) return null;
        const names = who.map((v) => (v.version === link.version ? v.name : `${v.name} (version ${v.version})`)).join(", ");
        return (
          <li key={String(good)} data-good={good ? "" : undefined}>
            <b>{good ? "Looks good" : "Needs changes"}</b>
            {names}
          </li>
        );
      })}
    </ul>
  );
}

/** Sends the pages the link has. New ones are left unticked, and when Inspa can't tell which it has, it asks first. */
function Update({ cmd, link }: { cmd: ShareCommands; link: SharedLinkDetail }) {
  const view = useViewApi();
  const pages = sharePages(useDoc((s) => s.frames));
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [open, setOpen] = useState(false);
  const match = link.pages ? linkPicks(pages, link.pages) : null;
  // With one page there is nothing to choose.
  const several = pages.length > 1;
  const known = !!match && !match.lost;
  const ticked = picked ?? match?.chosen ?? new Set<string>();
  const chosen = several ? pages.filter((p) => ticked.has(p.id)) : pages;
  const ask = several && !known && !open;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (ask) return setOpen(true);
    if (!chosen.length) return;
    const note = String(new FormData(e.currentTarget).get("note")).trim();
    void makeLink(cmd, { link: link.id, pages: chosen.map(({ id: _, ...p }) => p), ...(note ? { note } : {}) }, () => view.getState().popover === "share");
  };
  return (
    <form className="sh-update" onSubmit={submit}>
      {several && (known || open) ? (
        <div className="sh-line">
          <span className="ds-quiet" data-testid="share-update-count">{`${chosen.length} of ${pages.length} pages`}</span>
          <button type="button" className="ds-ghost" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="share-update-pages">
            {open ? "Hide pages" : "Choose pages"}
          </button>
        </div>
      ) : null}
      {several && open ? (
        <>
          {known ? null : (
            <p className="ds-quiet" role="status">
              {match?.lost
                ? "The link has a page that isn't on the canvas now. Check the pages, then update."
                : "Inspa doesn't know which pages this link has. Tick the ones to send, then update."}
            </p>
          )}
          <PageList
            pages={pages}
            checked={(id) => ticked.has(id)}
            onCheck={(id, on) => {
              const next = new Set(ticked);
              if (on) next.add(id);
              else next.delete(id);
              setPicked(next);
            }}
          />
        </>
      ) : null}
      <div className="sh-line">
        <input className="ds-in" name="note" aria-label="What changed" placeholder="What changed? (optional)" autoComplete="off" maxLength={300} />
        <button
          type="submit"
          className="ip-kit-btn"
          disabled={!ask && !chosen.length}
          title="Update the link to match the design now"
          data-testid="share-update"
        >
          Update link
        </button>
      </div>
    </form>
  );
}

function Comments({ link, act, cmd }: { link: SharedLinkDetail; act: Act; cmd: ShareCommands }) {
  const threads = link.thread.filter((c) => !c.parent);
  const open = threads.filter((c) => !c.resolved);
  const done = threads.filter((c) => c.resolved);
  const view = useViewApi();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => watchComments(link), [link]);
  // One marked done or deleted meanwhile is no longer picked.
  const chosen = open.filter((c) => picked.has(c.id));
  const pick = (id: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    setPicked(next);
  };
  const askPicked = () => {
    view.getState().open(null);
    setPicked(new Set());
    compose({ ...askAbout(link.id, chosen, link.thread), where: "app" });
  };
  const row = (c: LinkComment) => (
    <Comment
      key={c.id}
      comment={c}
      answers={link.thread.filter((a) => a.parent === c.id)}
      picked={picked.has(c.id)}
      onPick={pick}
      link={link}
      act={act}
      cmd={cmd}
    />
  );
  return (
    <section className="sh-talk" aria-label="Comments" data-testid="share-comments">
      <Worked link={link} act={act} cmd={cmd} />
      {open.length ? (
        <div className="sh-line sh-picks">
          <label className="sh-tick">
            <input
              type="checkbox"
              checked={chosen.length === open.length}
              ref={(box) => {
                if (box) box.indeterminate = chosen.length > 0 && chosen.length < open.length;
              }}
              onChange={(e) => setPicked(new Set(e.target.checked ? open.map((c) => c.id) : []))}
              data-testid="share-pick-all"
            />
            Pick all
          </label>
          {chosen.length ? (
            <button type="button" className="ip-kit-btn ip-kit-btn--primary" onClick={askPicked} data-testid="share-ask-picked">
              {`Ask Inspa about ${plural(chosen.length, "comment")}`}
            </button>
          ) : null}
        </div>
      ) : null}
      {open.map(row)}
      {open.length ? null : <p className="ds-quiet">{!link.comments ? "Comments are off." : done.length ? "All comments are done." : "No comments yet."}</p>}
      {done.length ? (
        <details>
          <summary>{`${done.length} done`}</summary>
          {done.map(row)}
        </details>
      ) : null}
    </section>
  );
}

/** After a run took the comments: they stay open until the person marks them done. */
function Worked({ link, act, cmd }: { link: SharedLinkDetail; act: Act; cmd: ShareCommands }) {
  const sent = useStore(askedStore, (s) => s.sent);
  const [marking, setMarking] = useState(false);
  const ids = workedOn(sent, link.id);
  const left = link.thread.filter((c) => !c.parent && !c.resolved && ids.has(c.id));
  if (!left.length) return null;
  const mark = async () => {
    setMarking(true);
    // One at a time, so that the link shown is the last answer; one that fails stays offered.
    await act(
      (async () => {
        let now = link;
        for (const c of left) {
          now = await cmd.resolve(link.id, c.id, true);
          keep(now);
          forget(link.id, new Set([c.id]));
        }
        return now;
      })(),
    );
    setMarking(false);
  };
  return (
    <div className="sh-note" role="status" data-testid="share-worked">
      <span>{`Inspa finished working on ${plural(left.length, "comment")}. Check the design first.`}</span>
      <div className="sh-line">
        <button type="button" className="ds-ghost" disabled={marking} onClick={() => forget(link.id, ids)} data-testid="share-worked-not-now">
          Not now
        </button>
        <button type="button" className="ip-kit-btn ip-kit-btn--primary" disabled={marking} onClick={() => void mark()} data-testid="share-worked-done">
          {`Mark ${left.length} as done`}
        </button>
      </div>
    </div>
  );
}

function Versions({ link, act, cmd }: { link: SharedLinkDetail; act: Act; cmd: ShareCommands }) {
  return (
    <ul className="sh-talk sh-rows" aria-label="Versions" data-testid="share-versions">
      {link.versions.map((v) => (
        <li key={v.number}>
          <div>
            <a href={`${link.url}?v=${v.number}`} target="_blank" rel="noreferrer" title="Open it in your browser">
              {`Version ${v.number}`}
            </a>
            <span className="ds-quiet">{[v.note, relativeTime(v.at)].filter(Boolean).join(" · ")}</span>
          </div>
          {v.number === link.version ? (
            <span className="sh-now">What people see</span>
          ) : (
            <button type="button" className="ip-kit-btn" onClick={() => void act(cmd.change(link.id, { version: v.number }))}>
              Show this one
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
function dayOf(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function Settings({ link, act, cmd, setFailed }: { link: SharedLinkDetail; act: Act; cmd: ShareCommands; setFailed: (why: string) => void }) {
  const [asking, setAsking] = useState<"password" | "delete" | null>(null);
  const change = (to: LinkChange) => void act(cmd.change(link.id, to));
  const remove = () =>
    cmd.remove(link.id).then(
      () => {
        const { state } = shareStore.getState();
        if (state) shareStore.setState({ state: { ...state, links: state.links.filter((l) => l.id !== link.id) } });
        show({ is: "links" });
        toast(`Deleted the link to ${link.title}`);
      },
      (e: unknown) => setFailed(whyNot(e)),
    );
  const setPassword = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password")).trim();
    if (password.length < LINK_PASSWORD_MIN) return setFailed(`A password needs ${LINK_PASSWORD_MIN} characters or more.`);
    setAsking(null);
    change({ password });
  };
  const rename = (title: string) => {
    if (title.trim() && title.trim() !== link.title) change({ title: title.trim() });
  };
  const lookAt = (text: string) => {
    if (text.trim() !== link.about) change({ about: text.trim() });
  };
  return (
    <div className="sh-body sh-settings" data-testid="share-settings">
      <label className="ds-lab">
        Name
        <input
          className="ds-in"
          defaultValue={link.title}
          maxLength={100}
          autoComplete="off"
          onBlur={(e) => rename(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") rename(e.currentTarget.value);
          }}
        />
      </label>
      {holdsAbout(link) ? (
        <label className="ds-lab">
          What should people look at? (optional)
          <input
            className="ds-in"
            defaultValue={link.about}
            maxLength={ABOUT_MAX}
            autoComplete="off"
            onBlur={(e) => lookAt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") lookAt(e.currentTarget.value);
            }}
            data-testid="share-about"
          />
        </label>
      ) : null}
      <label className="ds-lab">
        Expires (optional)
        <input
          className="ds-in"
          type="date"
          min={dayOf(Date.now())}
          defaultValue={link.expiresAt ? dayOf(link.expiresAt) : ""}
          onBlur={(e) => {
            const day = e.target.value;
            if (day !== (link.expiresAt ? dayOf(link.expiresAt) : "")) change({ expiresAt: day ? new Date(`${day}T23:59:59`).getTime() : null });
          }}
        />
      </label>
      <label className="sh-tick">
        <input type="checkbox" checked={link.comments} onChange={(e) => change({ comments: e.target.checked })} />
        Allow comments
      </label>
      <label className="sh-tick">
        <input type="checkbox" checked={link.history} onChange={(e) => change({ history: e.target.checked })} />
        Show earlier versions
      </label>
      <label className="sh-tick">
        <input
          type="checkbox"
          checked={link.password || asking === "password"}
          onChange={(e) => {
            if (e.target.checked) setAsking("password");
            else {
              setAsking(null);
              if (link.password) change({ password: null });
            }
          }}
        />
        Require a password
      </label>
      {asking === "password" ? (
        <form className="sh-line" onSubmit={setPassword}>
          <input
            className="ds-in"
            name="password"
            aria-label="Password"
            placeholder={`${LINK_PASSWORD_MIN} characters or more`}
            autoComplete="off"
            spellCheck={false}
            // biome-ignore lint/a11y/noAutofocus: the box above was just ticked
            autoFocus
          />
          <button type="submit" className="ip-kit-btn">
            Save
          </button>
        </form>
      ) : null}
      {asking === "delete" ? (
        <div className="sh-line">
          <span className="ds-quiet">The link will stop working and its comments will be deleted.</span>
          <button type="button" className="ds-ghost" onClick={() => setAsking(null)}>
            {" "}
            Cancel{" "}
          </button>
          <button type="button" className="ds-ghost" data-danger="" onClick={() => void remove()} data-testid="share-delete-yes">
            Delete
          </button>
        </div>
      ) : (
        <div className="sh-line">
          <button type="button" className="ip-kit-btn" onClick={() => change({ off: !link.off })} data-testid="share-off">
            {link.off ? "Turn the link on" : "Turn the link off"}
          </button>
          <button type="button" className="ds-ghost" data-danger="" onClick={() => setAsking("delete")} data-testid="share-delete">
            Delete link
          </button>
        </div>
      )}
    </div>
  );
}

const placeOf = (c: LinkComment) => [c.place?.what, c.page].filter(Boolean).join(" on ");

function Comment({
  comment: c,
  answers,
  picked,
  onPick,
  link,
  act,
  cmd,
}: {
  comment: LinkComment;
  answers: LinkComment[];
  picked: boolean;
  onPick: (id: string, on: boolean) => void;
  link: SharedLinkDetail;
  act: Act;
  cmd: ShareCommands;
}) {
  const view = useViewApi();
  const about = pageOf(
    useDoc((s) => s.frames),
    c.page,
  );
  const [answering, setAnswering] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = String(new FormData(e.currentTarget).get("body")).trim();
    if (!body) return;
    setAnswering(false);
    void act(cmd.answer(link.id, c.id, body));
  };
  const ask = () => {
    view.getState().open(null);
    compose({ text: `${c.author} commented on ${placeOf(c)}: “${c.body}”\n` });
  };
  return (
    <article className="sh-comment" data-testid="share-comment">
      <Said
        c={c}
        pick={
          c.resolved ? null : (
            <input
              type="checkbox"
              checked={picked}
              onChange={(e) => onPick(c.id, e.target.checked)}
              aria-label={`Pick ${c.author}'s comment`}
              data-testid="share-pick"
            />
          )
        }
      />
      {answers.map((a) => (
        <div key={a.id} className="sh-answer">
          <Said c={a} />
        </div>
      ))}
      {answering ? (
        <form className="sh-line" onSubmit={submit}>
          {/* biome-ignore lint/a11y/noAutofocus: Answer was just pressed */}
          <input className="ds-in" name="body" aria-label={`Answer ${c.author}`} placeholder="Your answer" autoComplete="off" maxLength={2000} autoFocus />
          <button type="submit" className="ip-kit-btn ip-kit-btn--primary">
            Send
          </button>
        </form>
      ) : (
        <div className="sh-do">
          {c.resolved ? null : (
            <button type="button" className="ds-ghost" onClick={ask} data-testid="share-ask">
              Ask Inspa
            </button>
          )}
          {about ? (
            <button
              type="button"
              className="ds-ghost"
              title={`Go to ${about.name} on the canvas`}
              onClick={(e) => goToPage(view, about, e.currentTarget)}
              data-testid="share-show"
            >
              Show
            </button>
          ) : null}
          <button type="button" className="ds-ghost" onClick={() => setAnswering(true)} data-testid="share-answer">
            Answer
          </button>
          <button type="button" className="ds-ghost" onClick={() => void act(cmd.resolve(link.id, c.id, !c.resolved))} data-testid="share-done">
            {c.resolved ? "Open again" : "Done"}
          </button>
        </div>
      )}
    </article>
  );
}

const Said = ({ c, pick }: { c: LinkComment; pick?: ReactNode }) => (
  <>
    <header>
      {pick}
      <b>{c.author}</b>
      <span className="ds-quiet">{relativeTime(c.at)}</span>
    </header>
    <p>{c.body}</p>
    {c.parent ? null : <p className="ds-quiet">{placeOf(c)}</p>}
  </>
);
