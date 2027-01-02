/**
 * Create PR: the pop-up under the button. What goes into the pull request, the steps while it is being created, and
 * what came of it. The daemon does the work and keeps how far it is (`handoffStatus`), so closing this stops nothing
 * and opening it again shows where it is. An HTML/CSS project has no pull request of its own: it gets {@link ToEngineers}.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ORIGINAL_APP, type DesignLinkState, type HandoffStatus } from "@inspa/protocol";
import { usePrototypes } from "../drafts/prototypes.js";
import { Swirl } from "../icons.js";
import { DesignValues, keptValues } from "./DesignValues.js";
import { ChecksBox, ChecksFound, ChecksRunning, useProjectChecks } from "./ProjectChecks.js";
import { PullLine } from "../panels/PullLine.js";
import { checkPull, pullNews, usePullNews } from "../panels/pull-store.js";
import { keep, linkPicks, sharePages } from "../share/store.js";
import { useCommands, useDoc, useSession, useViewApi, type HandoffInfo, type HandoffPages, type HandoffRequest, type StaticHandoffSent } from "../stores.js";
import { browserNotify, inBackground, prNote, type NotifyCommand } from "../surfaces/notify.js";
import { toast } from "../surfaces/toasts.js";
import "@inspa/kit/handoff.css";

type Progress = NonNullable<HandoffStatus["progress"]>;

const GH_CLI = "https://cli.github.com";
const words = (e: unknown, or: string) => (e instanceof Error && e.message ? e.message : or);
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const bare = (url: string) => url.replace(/^https?:\/\//, "");

/** How long the pull request waits for an edit still being made. */
const EDIT_WAIT_S = 60;

export function HandoffSheet({ onClose, closing }: { onClose: () => void; closing: boolean }) {
  const c = useCommands();
  const view = useViewApi();
  const cur = useSession((s) => s.cur);
  const frames = useDoc((s) => s.frames);
  const [info, setInfo] = useState<HandoffInfo | null>(null);
  const [status, setStatus] = useState<HandoffStatus | null>(null);
  const [overlap, setOverlap] = useState<{ design: string; route: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Sent from here and not answered yet. */
  const [sending, setSending] = useState(false);
  const [title, setTitle] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [pictures, setPictures] = useState(true);
  const [draft, setDraft] = useState(true);
  /** The pages unticked here; null: as the last send left them. */
  const [leave, setLeave] = useState<string[] | null>(null);
  /** A new pull request for the pages the earlier one doesn't have. */
  const [rest, setRest] = useState(false);
  /** Opened from a pull request: what was chosen here. */
  const [where, setWhere] = useState<"add" | "new" | null>(null);
  /** The design has a pull request, and this makes another one: its changes don't fit on that one any more. */
  const [instead, setInstead] = useState(false);
  /** Counts up when the pull request's newer changes came into the design. */
  const [got, setGot] = useState(0);
  /** Back at the form after a send that didn't work. */
  const [back, setBack] = useState(false);
  /** What is going; "no": it can't be worked out, and everything goes as before. */
  const [split, setSplit] = useState<HandoffPages | "no" | null>(null);
  const link = useDesignLink();
  const checks = useProjectChecks(cur, setError);
  const inDesign = useSession((s) => !!s.designs?.open && s.designs.open !== ORIGINAL_APP);
  const design = useSession((s) => s.designs?.open ?? "");
  /** The project's page, once it was put on GitHub from the project itself. */
  const [published, setPublished] = useState<string | null>(null);
  /** GitHub's sign-in was started here: once it is done, the pull request goes on. */
  const connecting = useRef(false);
  const open = useRef(true);
  const box = useRef<HTMLElement>(null);

  const page = (route: string) => frames.find((f) => f.route === route)?.name ?? route;
  const tagged = usePrototypes((s) => s.tagged);
  const staysOut = tagged.length > 0 && (
    <p className="v-pr-note" data-testid="handoff-prototypes">
      {tagged.length === 1
        ? `${page(tagged[0]!)} is a prototype, so it stays out`
        : `${count(tagged.length, "page")} are prototypes, so they stay out: ${tagged.map(page).join(", ")}`}
      . Take the tag off to send {tagged.length === 1 ? "it" : "them"}.
    </p>
  );
  const read = useCallback(async () => {
    const s = await c.handoffStatus!();
    if (open.current) setStatus(s);
    return s;
  }, [c]);

  useEffect(() => {
    open.current = true;
    let live = true;
    void (async () => {
      const next = await c.loadHandoff!();
      if (!next.engineers) await read();
      if (live) setInfo(next);
      const other = next.engineers ? null : await c.handoffOverlap!(next.routes).catch(() => null);
      if (live) setOverlap(other);
    })().catch((e) => live && setError(words(e, "Couldn't load your changes")));
    return () => {
      live = open.current = false;
    };
  }, [c, cur, read, got]);

  const news = usePullNews((s) => s.pull);
  useEffect(() => {
    if (c.pull) void checkPull(c.pull);
  }, [c]);
  const makeNew = () => {
    setWhere("new");
    setInstead(true);
    setBack(true);
  };
  // Asked for in Chat, which may be while this is open or still closing.
  const wanted = usePullNews((s) => s.instead);
  useEffect(() => {
    if (!wanted) return;
    pullNews.setState({ instead: false });
    makeNew();
  }, [wanted]);

  const busy = sending || status?.progress?.state === "running";
  const sentState = status?.progress?.state;
  useEffect(() => {
    if (!c.handoffPages) return setSplit("no");
    if (busy) return;
    let live = true;
    c.handoffPages({ ...(leave ? { leave } : {}), rest }).then(
      (p) => live && setSplit(p),
      () => live && setSplit("no"),
    );
    return () => {
      live = false;
    };
  }, [c, cur, leave, rest, busy, sentState, got]);
  const going = split === "no" ? null : split;
  const waiting = status?.connect?.state === "waiting";
  useEffect(() => {
    if (!busy && !waiting) return;
    const t = setInterval(() => void read().catch(() => undefined), 500);
    return () => clearInterval(t);
  }, [busy, waiting, read]);

  // The button that was pressed is gone once the next screen shows: focus stays in the pop-up, so Esc and Tab go on.
  const screen = !info || !checks.loaded ? "loading" : busy ? "sending" : (checks.gate?.state ?? status?.progress?.state ?? "form");
  const keepFocus = useCallback(() => {
    if (!closing && !box.current?.contains(document.activeElement)) box.current?.focus();
  }, [closing]);
  useEffect(keepFocus, [screen, keepFocus]);

  const from = rest ? undefined : status?.from;
  // A send that failed keeps its choice, also when this was closed in between.
  const to = from && (from.canAdd ? (where ?? status?.progress?.pullRequest ?? null) : "new");
  // Sent before, and now all of it goes into another one.
  const apart = !from && !rest && !!status?.pr?.open && (instead || (!status.progress?.result?.pushed && status.progress?.pullRequest === "new"));
  /** It goes onto a pull request that has changes the design doesn't: it would be refused. */
  const blocked = !rest && !apart && to !== "new" && (news?.state === "newer" || news?.state === "apart");
  const pages = info ? [...new Set(info.routes)] : [];
  const sentPages = going && going.pages.length > 1 ? going.pages.map((p) => p.route).filter((r) => !going.left.includes(r)) : pages;
  const suggested = info ? (sentPages.length === 1 ? `${info.name} on ${page(sentPages[0]!)}` : info.name) : "";
  /** Unticking a page unticks the ones it can't be split from. */
  const tick = (p: HandoffPages["pages"][number], on: boolean) => {
    const group = [p.route, ...p.with];
    const now = going!.left.filter((r) => !group.includes(r));
    const next = on ? now : [...now, ...group];
    setTitle(null);
    // Said at once, so a second click builds on the first.
    setSplit({ ...going!, left: next });
    setLeave(next);
  };
  const send = async (over: Partial<HandoffRequest> = {}) => {
    if (sending) return;
    // The project's checks go first, when asked for; passing or "Send anyway" comes back here.
    if (checks.due()) return void checks.run(() => send(over));
    setSending(true);
    setBack(false);
    setError(null);
    let failed: string | null = null;
    try {
      const ask = {
        title: (title ?? suggested).trim() || suggested,
        notes: notes.trim(),
        // They go into a pull request's text, and one that is there keeps its own.
        pictures: pictures && to !== "add",
        draft,
        ...(to ? { pullRequest: to } : apart ? { pullRequest: "new" as const } : {}),
        ...(link.link && link.add ? { shareLink: true } : {}),
        ...(keptValues.getState()[design]?.length ? { onPurpose: [...keptValues.getState()[design]!] } : {}),
        // A push onto the open pull request keeps its pages; anything else says what is ticked.
        ...(going && (rest || apart || !status?.pr?.open) ? { leave: going.left } : {}),
        ...(rest ? { rest } : {}),
        ...over,
      };
      // An edit still being saved goes in too: it is waited for.
      for (let left = EDIT_WAIT_S; ; left--) {
        try {
          await c.sendHandoff!(ask);
          break;
        } catch (e) {
          if (!left || !open.current || !/An edit is still running/.test(words(e, ""))) throw e;
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    } catch (e) {
      failed = words(e, "Couldn't create the pull request");
    }
    const done = (await read().catch(() => null))?.progress;
    if (!failed && done?.result?.pushed) {
      setRest(false);
      setLeave(null);
      setInstead(false);
      setWhere(null);
    }
    if (c.pull) void checkPull(c.pull);
    // The steps say why it stopped; this is for what never got that far.
    if (failed && !done && open.current) setError(failed);
    setSending(false);
    const note = prNote(done?.result?.prUrl);
    if (note && inBackground()) ((c as { notify?: NotifyCommand }).notify ?? browserNotify)(note, () => window.focus());
    if (!open.current) toast(note?.title ?? "Couldn't create the pull request. See why in Export › Pull request");
  };

  // What was made so far is not a list of changes any more: the page is read again once this is closed.
  useEffect(() => (published ? () => window.location.reload() : undefined), [published]);

  // The pull request that left pages out is over: what is left to send is those pages.
  const over = !!status?.pr && !status.pr.open && !!going?.waiting.length;
  useEffect(() => {
    if (!over) return;
    setSplit(null);
    setRest(true);
  }, [over]);

  const connected = status?.connect?.state === "connected";
  useEffect(() => {
    if (!connected || !connecting.current) return;
    connecting.current = false;
    void send();
  }, [connected]);

  const connect = async () => {
    connecting.current = true;
    setError(null);
    await c.connectGithub!().then(read, (e) => setError(words(e, "Couldn't start the sign-in")));
  };

  const otherWays = () => {
    onClose();
    view.getState().open("export");
  };

  const into = status && [status.into, status.repo].filter(Boolean).join(" on ");
  const target = status && [status.repo, `into ${status.into}`].filter(Boolean).join(", ");
  const p = status?.progress;
  const changes = info?.changes.length ?? 0;
  const frame = (heading: string, sub: ReactNode, body: ReactNode) => (
    <section
      ref={box}
      className="v-pr"
      role="dialog"
      aria-label={heading}
      tabIndex={-1}
      data-testid="handoff"
      data-closing={closing || undefined}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="v-pr-h">
        <div role="status">
          <h2>{heading}</h2>
          {sub && <p>{sub}</p>}
        </div>
        <button type="button" className="v-pr-x" aria-label="Close" onClick={onClose} data-testid="handoff-close">
          <Icon d="M4 4l8 8M12 4l-8 8" />
        </button>
      </div>
      {body}
      {error && (
        <p className="v-pr-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );

  if (!info || (!info.engineers && (!status || !checks.loaded))) return frame("Create a pull request", error ? null : "Loading your changes…", null);
  if (info.engineers) return <ToEngineers info={info} repo={info.engineers.repo} pages={pages.length} frame={frame} onError={setError} />;

  if (busy) {
    const now: Progress =
      p?.state === "running"
        ? p
        : {
            state: "running",
            step: "check",
            branch: "",
            draft,
            ...(to ? { pullRequest: to } : {}),
            ...(pictures && to !== "add" ? { pictures: { done: 0, total: 0 } } : {}),
          };
    return frame(
      now.pullRequest === "add" && from ? `Adding to pull request ${from.number}` : "Creating your pull request",
      now.pullRequest === "add" ? status?.repo : target,
      <>
        <Steps p={now} />
        <p>You can close this while it works.</p>
      </>,
    );
  }

  if (checks.gate?.state === "running") return frame("Running your project's checks", "Nothing is sent yet.", <ChecksRunning checks={checks} />);
  if (checks.gate?.state === "found") return frame("Your project's checks didn't pass", "Nothing was sent.", <ChecksFound checks={checks} onAsked={onClose} />);

  if (published || (status && !status.hosted && status.publishAs && c.publishProject))
    return (
      <PublishProject
        name={status?.publishAs ?? ""}
        connect={status?.connect ?? null}
        url={published}
        frame={frame}
        onScreen={keepFocus}
        onConnect={() => c.connectGithub!().then(read)}
        onOther={otherWays}
        onDone={async (url) => {
          setError(null);
          // In a design the pull request comes next.
          if (inDesign) await read();
          else setPublished(url);
        }}
        onError={setError}
      />
    );

  if (status && !status.hosted && changes)
    return frame(
      "This project isn't on GitHub yet",
      null,
      <>
        <p>You need the project on GitHub to create a pull request. You can still export your changes and send them to a developer.</p>
        <button type="button" className="ip-kit-btn ip-kit-btn--primary v-pr-go" onClick={otherWays} data-testid="handoff-other-ways">
          Export the changes
        </button>
      </>,
    );

  /** Its newer changes, or that it is over. */
  const pullLine = (own = true) =>
    !rest &&
    !apart && (
      <PullLine
        // Merged or closed, what is below makes a new one already.
        {...(own && blocked ? { onNew: makeNew } : {})}
        onGot={() => {
          // The choice stays: the send that was refused is not there any more to remember it.
          setWhere(to ?? null);
          setBack(true);
          setGot((n) => n + 1);
        }}
      />
    );

  if (!back && (p?.state === "failed" || (p?.result && !p.result.pushed))) {
    const r = p.result;
    const github = r?.needsGithub;
    const code = status!.connect;
    return frame(
      github ? "GitHub isn't connected" : p.pullRequest === "add" && from ? `Couldn't add to pull request ${from.number}` : "Couldn't create the pull request",
      "Nothing was sent.",
      <>
        <Steps p={p} bad={github ? "Connect GitHub to continue." : (p.error ?? r?.reason ?? "It stopped before it was sent.")} />
        {github ? (
          <ConnectGithub how={github} code={code} go={to === "add" ? "Send" : "Create PR"} onConnect={() => void connect()} onGo={() => void send()} />
        ) : blocked ? (
          pullLine(false)
        ) : (
          <button type="button" className="ip-kit-btn ip-kit-btn--primary v-pr-go" onClick={() => void send()} data-testid="handoff-again">
            Try again
          </button>
        )}
        {((from && p.pullRequest === "add") || blocked) && (
          <button type="button" className="ip-kit-btn" onClick={makeNew} data-testid="handoff-new-instead">
            Make a new pull request
          </button>
        )}
        {(r?.patch || github) && (
          <div className="v-pr-card" role="group" aria-label="Other ways to send it">
            <div className="h">Other ways to send it</div>
            {r?.patch && (
              <>
                <div className="r">
                  <span>Copy the changes as a patch</span>
                  <Copy text={r.patch} what="the patch" />
                </div>
                <div className="r">
                  <span>Save the patch as a file</span>
                  <button type="button" className="ip-kit-btn v-pr-sm" onClick={() => savePatch(p.branch, r.patch!)} data-testid="handoff-save">
                    Save
                  </button>
                </div>
              </>
            )}
            {c.exports && (
              <div className="r">
                <span>Export images or the code</span>
                <button type="button" className="ip-kit-btn v-pr-sm" onClick={otherWays} data-testid="handoff-other-ways">
                  Export
                </button>
              </div>
            )}
            {github && p.pullRequest !== "add" && (
              <div className="r">
                <span>Only push the branch</span>
                <button type="button" className="ip-kit-btn v-pr-sm" onClick={() => void send({ push: true })} data-testid="handoff-push">
                  Push
                </button>
              </div>
            )}
          </div>
        )}
      </>,
    );
  }

  const pr = status!.pr;
  const url = rest || apart ? null : (p?.result?.prUrl ?? (pr?.open && !pr.changed ? pr.url : null));
  const waitingPages = !rest && going?.waiting.length ? going.waiting : null;
  const theRest = waitingPages && (
    <>
      <p className="v-pr-note" data-testid="handoff-waiting">
        Not in it: {waitingPages.map(page).join(", ")}.
      </p>
      <button
        type="button"
        className="ip-kit-btn"
        onClick={() => {
          setSplit(null);
          setRest(true);
          setLeave(null);
          setTitle(null);
          setNotes("");
        }}
        data-testid="handoff-rest"
      >
        Send the other pages
      </button>
    </>
  );
  if (url) {
    const r = p?.result;
    const shots = !!(r?.before && r.after);
    const what = `${count(changes, "change")}${shots ? " and before and after pictures" : ""}`;
    return frame(
      `${prName(url)} is ready`,
      r?.added ? "It has your new changes." : p?.draft ? `A draft, with ${what}.` : `With ${what}.`,
      <>
        {shots && (
          <div className="v-pr-shots">
            {(["before", "after"] as const).map((side) => (
              <figure key={side}>
                <img src={r![side]} alt="" />
                <figcaption>{side === "before" ? "Before" : "After"}</figcaption>
              </figure>
            ))}
          </div>
        )}
        {r && !shots && !r.added && p?.pictures && (
          <p>{r.picturesSkipped ? "Couldn't take the before and after pictures." : "Couldn't take some of the before and after pictures."}</p>
        )}
        {r?.warning && <p>{r.warning}</p>}
        {pr?.open && pullLine()}
        <label className="v-pr-lab">
          Link
          <span className="v-pr-row">
            <input className="ip-kit-input v-pr-mono" readOnly value={bare(url)} onFocus={(e) => e.currentTarget.select()} data-testid="handoff-link" />
            <Copy text={url} what="the link" />
          </span>
        </label>
        <LinkButton href={url} primary>
          Open on GitHub
        </LinkButton>
        <p>You can keep editing and send new changes to this pull request. Inspa never merges it for you.</p>
        {theRest}
      </>,
    );
  }

  if (p?.result && !rest && !back) {
    const r = p.result;
    return frame(
      "Your branch is pushed",
      r.reason ?? "No pull request is open yet.",
      <>
        <p className="v-pr-mono">{p.branch}</p>
        {r.compareUrl && (
          <LinkButton href={r.compareUrl} primary>
            Open the pull request page
          </LinkButton>
        )}
        {theRest}
      </>,
    );
  }

  const update = pr?.open && !rest && !apart ? pr : null;
  const several = going && going.pages.length > 1 ? going.pages : null;
  const none = !!several && going!.left.length === several.length;
  const rows = going ? info.changes.filter((x) => x.n === undefined || going.steps.includes(x.n)) : info.changes;
  if (!changes)
    return frame(
      update ? `${prName(update.url)} is open` : "Nothing to send yet",
      update ? "This design has no changes any more." : null,
      <>
        <p>
          {update
            ? "You undid every change. Make a new one to send, or close the pull request on GitHub."
            : "Change a page to send it. Prototypes aren't included."}
        </p>
        {staysOut}
        {update && (
          <LinkButton href={update.url} primary>
            Open on GitHub
          </LinkButton>
        )}
      </>,
    );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(update ? { push: true } : {});
  };
  /** A new pull request, with its own title and text. */
  const own = !update && (!from || to === "new");
  const newOne =
    from &&
    `${to === "new" && !from.canAdd ? "It goes" : "Goes"} into ${status!.into}, ${
      from.fork ? `with the changes of pull request ${from.number} too, as that one comes from a fork.` : "with only your changes."
    }`;
  return frame(
    update ? `${prName(update.url)} is open` : rest ? "Send the other pages" : from?.canAdd ? "Send your changes" : "Create a pull request",
    update
      ? "This design has changed since it was created."
      : from?.canAdd
        ? `${info.name}, started from pull request ${from.number}`
        : `${info.name}, into ${into}`,
    <form className="v-pr-form" onSubmit={submit}>
      {pullLine()}
      {apart && (
        <p className="v-pr-note" data-testid="handoff-apart">
          This makes a new pull request with all of this design's changes. Pull request {pr!.number} stays as it is.
        </p>
      )}
      {from?.canAdd && (
        <div className="v-pr-card" role="radiogroup" aria-label="Where your changes go">
          <div className="h">Where your changes go</div>
          {(
            [
              ["add", `Add to pull request ${from.number}`, "Your changes go onto its branch."],
              ["new", "Make a new pull request", newOne],
            ] as const
          ).map(([value, label, hint]) => (
            <div key={value} className="r">
              <label className="v-pr-ck v-pr-page">
                <input type="radio" name="where" checked={to === value} onChange={() => setWhere(value)} data-testid={`handoff-where-${value}`} />
                <span>
                  {label}
                  <small>{hint}</small>
                </span>
              </label>
            </div>
          ))}
        </div>
      )}
      {from && !from.canAdd && (
        <p className="v-pr-note" data-testid="handoff-cant-add">
          Inspa can't add to pull request {from.number}, so this makes a new one. {newOne}
        </p>
      )}
      {own && (
        <>
          <label className="v-pr-lab">
            Title
            <input className="ip-kit-input" value={title ?? suggested} maxLength={200} onChange={(e) => setTitle(e.target.value)} data-testid="handoff-title" />
          </label>
          <label className="v-pr-lab">
            Note for reviewers
            <textarea
              className="ip-kit-input"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Why you made these changes"
              data-testid="handoff-notes"
            />
          </label>
        </>
      )}
      {several && !update && (
        <div className="v-pr-card" role="group" aria-label="Pages">
          <div className="h">Pages</div>
          <ul>
            {several.map((q) => {
              const on = !going!.left.includes(q.route);
              const also = q.also.filter((r) => !q.with.includes(r));
              const why = [
                rest && q.sent && !on ? "In the earlier pull request." : "",
                q.fixed ? "Another change builds on it, so it goes too." : "",
                q.with.length ? `Same lines as ${q.with.map(page).join(", ")}, so they go together.` : "",
                on && also.length ? `Also changes ${also.map(page).join(", ")}.` : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <li key={q.route} className="r">
                  <label className="v-pr-ck v-pr-page">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={q.fixed || (rest && q.sent)}
                      onChange={(e) => tick(q, e.target.checked)}
                      data-testid="handoff-page"
                    />
                    <span>
                      {page(q.route)}
                      {why && <small>{why}</small>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <Changes changes={rows} pages={going?.pages.length ? going.pages.length - going.left.length : pages.length} size={going} />
      {staysOut}
      {theRest}
      {own && (
        <>
          <label className="v-pr-ck">
            <input type="checkbox" checked={pictures} onChange={(e) => setPictures(e.target.checked)} data-testid="handoff-pictures" />
            Add before and after pictures
          </label>
          <label className="v-pr-ck">
            <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} data-testid="handoff-draft" />
            Open as a draft
          </label>
          <ShareLinkBox share={link} />
        </>
      )}
      <ChecksBox checks={checks} />
      {overlap && (
        <p className="v-pr-note" data-testid="handoff-overlap">
          {overlap.design} also changes {page(overlap.route)}. The second one to merge may need a small fix.
        </p>
      )}
      <button
        type="submit"
        className="ip-kit-btn ip-kit-btn--primary v-pr-go"
        disabled={blocked || (!update && (link.updating || none || to === null))}
        data-testid="handoff-send"
      >
        {update ? "Send the new changes" : to === "add" ? `Add to pull request ${from!.number}` : to === null ? "Send" : "Create PR"}
      </button>
      {update && <LinkButton href={update.url}>Open on GitHub</LinkButton>}
      <DesignValues design={design} onShown={onClose} />
    </form>,
  );
}

type DesignLinkBox = ReturnType<typeof useDesignLink>;

/** The open design's live share link, as the box for it needs it; no link without a sign-in or one made from it. */
function useDesignLink() {
  const c = useCommands();
  const view = useViewApi();
  const frames = useDoc((s) => s.frames);
  const cur = useSession((s) => s.cur);
  const [state, setState] = useState<DesignLinkState | null>(null);
  const [updating, setUpdating] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const share = c.share;
  const read = useCallback(() => share?.designLink?.().then(setState, () => setState(null)), [share]);
  useEffect(() => void read(), [read, cur]);

  const choose = (add: boolean) => {
    setState((s) => s && { ...s, add });
    void share?.chooseDesignLink?.(add).catch(() => undefined);
  };
  /** Sends the same pages again; when it can't tell which, the Share menu asks. */
  const update = async () => {
    const now = state?.link;
    if (!now || !share || updating) return;
    const pages = sharePages(frames);
    const match = now.pages && linkPicks(pages, now.pages);
    // One page needs no choosing.
    const chosen = pages.length === 1 ? pages : match && !match.lost ? pages.filter((p) => match.chosen.has(p.id)) : [];
    if (!chosen.length) return view.getState().open("share");
    setUpdating(true);
    setFailed(null);
    try {
      keep((await share.create({ link: now.id, pages: chosen.map(({ id: _, ...p }) => p) })).link);
      await read();
    } catch (e) {
      setFailed(words(e, "Couldn't update the link"));
    }
    setUpdating(false);
  };
  return { link: state?.link ?? null, add: state?.add ?? false, updating, failed, choose, update };
}

/** Off until the person ticks it: the repository may be public, and then so is the link. */
function ShareLinkBox({ share }: { share: DesignLinkBox }) {
  const { link, add, updating, failed, choose, update } = share;
  if (!link) return null;
  return (
    <>
      <label className="v-pr-ck">
        <input type="checkbox" checked={add} onChange={(e) => choose(e.target.checked)} data-testid="handoff-share-link" />
        Add the share link
      </label>
      <p className="v-pr-note">
        Anyone who can see the pull request can see the link{link.password ? ". It asks for a password, which isn't added." : " and open it."}
      </p>
      {link.stale && (
        <p className="v-pr-note" data-testid="handoff-share-stale">
          The link is older than your changes.{" "}
          <button type="button" className="ip-kit-btn v-pr-sm" disabled={updating} onClick={() => void update()} data-testid="handoff-share-update">
            {updating ? "Updating the link…" : "Update link"}
          </button>
        </p>
      )}
      {failed && (
        <p className="v-pr-error" role="alert">
          {failed}
        </p>
      )}
    </>
  );
}

/** GitHub isn't connected: its own tool to install, or the sign-in and its code. `go`: what comes after, when the sign-in was done elsewhere. */
function ConnectGithub({
  how,
  code,
  go,
  onConnect,
  onGo,
}: {
  how: "install" | "sign-in";
  code: HandoffStatus["connect"];
  go: string;
  onConnect: () => void;
  onGo: () => void;
}) {
  if (how === "install")
    return (
      <>
        <p>Inspa uses GitHub CLI, GitHub's free tool, to connect. Install it, then try again.</p>
        <LinkButton href={GH_CLI} primary>
          Get GitHub CLI
        </LinkButton>
        <button type="button" className="ip-kit-btn" onClick={onGo} data-testid="handoff-again">
          Try again
        </button>
      </>
    );
  if (code?.state === "waiting")
    return (
      <div className="v-pr-code" role="status">
        {code.code ? (
          <>
            <span>Enter this code on GitHub:</span>
            <span className="v-pr-row">
              <b data-testid="handoff-code">{code.code}</b>
              <Copy text={code.code} what="the code" />
            </span>
            <LinkButton href={code.url ?? "https://github.com/login/device"} primary>
              Open GitHub
            </LinkButton>
          </>
        ) : (
          "Getting a code from GitHub…"
        )}
      </div>
    );
  const connected = code?.state === "connected";
  return (
    <>
      {code?.state === "failed" && <p className="v-pr-error">{code.message ?? "You didn't finish signing in."}</p>}
      <button type="button" className="ip-kit-btn ip-kit-btn--primary v-pr-go" onClick={connected ? onGo : onConnect} data-testid="handoff-connect">
        {connected ? go : "Connect GitHub"}
      </button>
    </>
  );
}

/** A project that is only on this computer: a repository of its own on GitHub, with the project in it. */
function PublishProject({
  name: suggested,
  connect: code,
  url,
  frame,
  onScreen,
  onConnect,
  onOther,
  onDone,
  onError,
}: {
  name: string;
  connect: HandoffStatus["connect"];
  /** It is there. */
  url: string | null;
  frame: (heading: string, sub: ReactNode, body: ReactNode) => ReactNode;
  /** Another screen shows. */
  onScreen: () => void;
  onConnect: () => Promise<unknown>;
  onOther: () => void;
  onDone: (url: string) => Promise<void>;
  onError: (e: string | null) => void;
}) {
  const c = useCommands();
  const direct = useSession((s) => !!s.designs?.original.direct);
  const [name, setName] = useState(suggested);
  const [hidden, setHidden] = useState(true);
  const [busy, setBusy] = useState(false);
  const [needs, setNeeds] = useState<"install" | "sign-in" | null>(null);
  const [secrets, setSecrets] = useState<string[] | null>(null);
  /** The sign-in was started here: once it is done, this goes on. */
  const connecting = useRef(false);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const send = async (anyway = !!secrets) => {
    if (busy) return;
    setBusy(true);
    onError(null);
    try {
      const r = await c.publishProject!({ name: name.trim(), private: hidden, ...(anyway ? { anyway } : {}) });
      if (r.url) {
        if (open.current) await onDone(r.url);
        else {
          toast("Your project is on GitHub");
          // As when this is closed after it.
          if (direct) window.location.reload();
        }
        return;
      }
      if (!open.current) return toast("Couldn't put your project on GitHub. Open Export to try again");
      setNeeds(r.needsGithub ?? null);
      setSecrets(r.secrets ?? (anyway ? secrets : null));
      if (r.problem) onError(r.problem);
    } catch (e) {
      if (open.current) onError(words(e, "Couldn't put it on GitHub"));
      else toast("Couldn't put your project on GitHub. Open Export to try again");
    } finally {
      if (open.current) setBusy(false);
    }
  };

  const connected = code?.state === "connected";
  useEffect(() => {
    if (!connected || !connecting.current) return;
    connecting.current = false;
    void send();
  }, [connected]);
  useEffect(onScreen, [busy, needs, secrets, url, onScreen]);

  if (url)
    return frame(
      "Your project is on GitHub",
      hidden ? "Only you and the people you invite can see it." : "Anyone can see it.",
      <>
        <label className="v-pr-lab">
          Link
          <span className="v-pr-row">
            <input className="ip-kit-input v-pr-mono" readOnly value={bare(url)} onFocus={(e) => e.currentTarget.select()} data-testid="publish-link" />
            <Copy text={url} what="the link" />
          </span>
        </label>
        <LinkButton href={url} primary>
          Open on GitHub
        </LinkButton>
        <p>From now on, your changes start a design that you can send as a pull request.</p>
      </>,
    );
  if (busy) return frame("Putting your project on GitHub", name, <p role="status">You can close this while it works.</p>);
  if (needs)
    return frame(
      "GitHub isn't connected",
      "Nothing was sent.",
      <ConnectGithub
        how={needs}
        code={code}
        go="Put it on GitHub"
        onConnect={() => {
          connecting.current = true;
          onError(null);
          onConnect().catch((e: unknown) => onError(words(e, "Couldn't start the sign-in")));
        }}
        onGo={() => void send()}
      />,
    );
  if (secrets)
    return frame(
      "Check these files first",
      "Nothing was sent.",
      <>
        <p>These files may contain a password or key, now or in an earlier version. Anyone who can see the project on GitHub could use it.</p>
        <div className="v-pr-card">
          {/* A list longer than the card scrolls, so it is a Tab stop. */}
          <ul tabIndex={secrets.length > 5 ? 0 : undefined} aria-label="Files" data-testid="publish-secrets">
            {secrets.map((f) => (
              <li key={f} className="r" title={f}>
                <span className="v-pr-mono">{f}</span>
              </li>
            ))}
          </ul>
        </div>
        <button type="button" className="ip-kit-btn ip-kit-btn--primary v-pr-go" onClick={() => setSecrets(null)} data-testid="publish-back">
          Go back
        </button>
        <button type="button" className="ip-kit-btn" onClick={() => void send(true)} data-testid="publish-anyway">
          Put it on GitHub anyway
        </button>
      </>,
    );
  return frame(
    "This project isn't on GitHub yet",
    "Add it to send your changes to your team as pull requests.",
    <form
      className="v-pr-form"
      onSubmit={(e) => {
        e.preventDefault();
        void send(false);
      }}
    >
      <label className="v-pr-lab">
        Name on GitHub
        <input
          className="ip-kit-input v-pr-mono"
          required
          value={name}
          maxLength={140}
          spellCheck={false}
          onChange={(e) => setName(e.target.value)}
          data-testid="publish-name"
        />
      </label>
      <p className="v-pr-note">This adds it to your own account. To use an organization, add its name first: acme/{name.split("/").pop() || "app"}</p>
      <label className="v-pr-ck">
        <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} data-testid="publish-private" />
        Private
      </label>
      <p className="v-pr-note">{hidden ? "Only you and the people you invite can see it." : "Anyone on the internet can see its code."}</p>
      {direct ? (
        <p className="v-pr-note">
          This includes everything you've made so far. You won't be able to undo those changes from History, and new changes will start a design.
        </p>
      ) : null}
      <button type="submit" className="ip-kit-btn ip-kit-btn--primary v-pr-go" data-testid="publish-go">
        Put it on GitHub
      </button>
      <button type="button" className="ip-kit-btn" onClick={onOther} data-testid="handoff-other-ways">
        Export the changes instead
      </button>
    </form>,
  );
}

function prName(url: string): string {
  const n = /\/pull\/(\d+)/.exec(url)?.[1];
  return n ? `Pull request ${n}` : "Your pull request";
}

const STEPS = ["check", "pictures", "push", "open"] as const;

/** The four steps, as far as they got. `bad`: why it stopped at the one it was on. */
function Steps({ p, bad }: { p: Progress; bad?: string }) {
  const at = STEPS.indexOf(p.step);
  const shots = p.pictures;
  const row = (step: (typeof STEPS)[number], label: string, value?: string, more?: ReactNode) => {
    const i = STEPS.indexOf(step);
    const state = i < at ? "ok" : i > at ? "no" : bad ? "bad" : "now";
    return (
      <li key={step} data-state={state} aria-current={state === "now" ? "step" : undefined}>
        <span className="v-pr-o" aria-hidden="true">
          {state === "ok" ? <Icon d="M3.500 8.500l3 3 6-7" /> : state === "bad" ? "!" : state === "now" ? <Swirl /> : null}
        </span>
        <span>{label}</span>
        <span className="m">{value}</span>
        {state === "bad" ? <div className="b">{bad}</div> : more && <div className="b">{more}</div>}
      </li>
    );
  };
  return (
    <ol className="v-pr-steps" data-testid="handoff-steps">
      {row("check", "Checking your changes", p.lines === undefined ? undefined : count(p.lines, "line"))}
      {shots && row("pictures", "Taking pictures", shots.total ? `${shots.done} of ${shots.total}` : at > 1 ? "None" : undefined)}
      {row(
        "push",
        "Pushing the branch",
        undefined,
        at === 2 && (p.pullRequest !== "add" || p.output) && (
          <div className="v-pr-term">
            {p.pullRequest !== "add" && <b>git push origin {p.branch}</b>}
            {p.output && <div>{p.output}</div>}
          </div>
        ),
      )}
      {p.pullRequest !== "add" && row("open", "Opening the pull request")}
    </ol>
  );
}

function Changes({ changes, pages, size }: { changes: HandoffInfo["changes"]; pages: number; size?: { files: number; lines: number } | null }) {
  const much = [pages > 0 ? count(pages, "page") : "", size?.files ? count(size.files, "file") : "", size?.files ? count(size.lines, "line") : ""].filter(
    Boolean,
  );
  return (
    <div className="v-pr-card" role="group" aria-label="What's included">
      <div className="h">
        {count(changes.length, "change")}
        {much.length > 0 && (
          <span className="m" data-testid="handoff-size">
            {much.join(", ")}
          </span>
        )}
      </div>
      {/* A list longer than the card scrolls, so it is a Tab stop. */}
      <ul tabIndex={changes.length > 5 ? 0 : undefined} aria-label="Changes">
        {changes.map((x, i) => (
          <li key={i} className="r" title={x.value ? `${x.label}: ${x.value}` : x.label} data-testid="handoff-change">
            <span>{x.label}</span>
            {x.value && <span className="v-pr-mono">{x.value}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** An HTML/CSS project: its changes go to the engineers' own repository as an issue with the pages and pictures. */
function ToEngineers({
  info,
  repo,
  pages,
  frame,
  onError,
}: {
  info: HandoffInfo;
  repo: string;
  pages: number;
  frame: (heading: string, sub: ReactNode, body: ReactNode) => ReactNode;
  onError: (e: string | null) => void;
}) {
  const c = useCommands();
  const [title, setTitle] = useState(info.name);
  const [notes, setNotes] = useState("");
  const [to, setTo] = useState(repo);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<StaticHandoffSent | null>(null);
  if (sent) {
    return frame(
      sent.url ? "Sent to your engineers" : "Your changes are ready to send",
      `The pages, their code and pictures are in ${sent.rel}.`,
      sent.url && (
        <LinkButton href={sent.url} primary>
          Open on GitHub
        </LinkButton>
      ),
    );
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    onError(null);
    try {
      setSent(await c.sendToEngineers!({ title: title.trim(), notes: notes.trim(), to: to.trim() }));
    } catch (err) {
      onError(words(err, "Couldn't send it"));
    }
    setBusy(false);
  };
  return frame(
    "Send to your engineers",
    "These pages are plain HTML. Your engineers will build them into their app.",
    <form className="v-pr-form" onSubmit={(e) => void submit(e)}>
      <label className="v-pr-lab">
        Title
        <input className="ip-kit-input" required value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} data-testid="handoff-title" />
      </label>
      <label className="v-pr-lab">
        Note for your engineers
        <textarea className="ip-kit-input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="handoff-notes" />
      </label>
      <label className="v-pr-lab">
        Their repository on GitHub
        <input
          className="ip-kit-input v-pr-mono"
          required
          value={to}
          placeholder="owner/name"
          spellCheck={false}
          onChange={(e) => setTo(e.target.value)}
          data-testid="handoff-to"
        />
      </label>
      <Changes changes={info.changes} pages={pages} />
      <button type="submit" className="ip-kit-btn ip-kit-btn--primary v-pr-go" aria-disabled={busy || undefined} data-testid="handoff-send">
        {busy ? "Sending…" : "Send"}
      </button>
    </form>,
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function LinkButton({ href, primary, children }: { href: string; primary?: boolean; children: ReactNode }) {
  return (
    <a className={`ip-kit-btn${primary ? " ip-kit-btn--primary v-pr-go" : ""}`} href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

function Copy({ text, what }: { text: string; what: string }) {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), 1500);
    return () => clearTimeout(t);
  }, [said]);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setSaid("Copied"),
      () => setSaid("Couldn't copy"),
    );
  return (
    <button
      type="button"
      className="ip-kit-btn v-pr-sm"
      aria-label={said ?? `Copy ${what}`}
      aria-live="polite"
      onClick={() => void copy()}
      data-testid="handoff-copy"
    >
      {said ?? "Copy"}
    </button>
  );
}

function savePatch(branch: string, text: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/x-patch" }));
  a.download = `${branch.replace(/^.*\//, "")}.patch`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
