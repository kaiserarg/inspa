/** What Share shows wherever a design is kept: where that is, which pages go, and what people will see of them. */
import { useState, type FormEvent, type ReactNode } from "react";
import type { SharedLink, SharedPages, SharePage, SharePlace, ShareState } from "@inspa/protocol";
import { useStore } from "zustand";
import { Seg } from "../designs/Seg.js";
import { relativeTime } from "../history/turns.js";
import { useDoc, type ShareCommands } from "../stores.js";
import { toast } from "../surfaces/toasts.js";
import { newsStore } from "./news.js";
import { linkPicks, sharePages, shareStore, show, whyNot } from "./store.js";

export function Head({ title, back }: { title: string; back?: boolean }) {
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

export const Problem = ({ children }: { children: ReactNode }) =>
  children ? (
    <p className="ex-error sh-error" role="alert">
      {children}
    </p>
  ) : null;

export const plural = (n: number, one: string) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);

export const aboutLink = (l: SharedLink) =>
  [
    l.off ? "Off" : l.password ? "With a password" : "Anyone with the link",
    l.views ? `opened by ${plural(l.views, "person").replace("persons", "people")}` : "not opened yet",
    `updated ${relativeTime(l.updatedAt)}`,
  ].join(" · ");

/** The links on Inspa Cloud, to open one. */
export function LinkRows({ links }: { links: readonly SharedLink[] }) {
  const fresh = useStore(newsStore, (s) => s.fresh);
  return (
    <div className="ds-list">
      {links.map((l) => (
        <button key={l.id} type="button" className="ex-row" onClick={() => show({ is: "link", id: l.id })} data-testid="share-link-row">
          <span>
            <b>{l.title}</b>
            <span className="ex-why">{aboutLink(l)}</span>
          </span>
          {fresh[l.id] ? <span className="sh-count">New</span> : null}
          {l.changes ? <span className="sh-count">Needs changes</span> : null}
          {l.openComments ? <span className="sh-count">{plural(l.openComments, "comment")}</span> : null}
        </button>
      ))}
    </div>
  );
}

const WHERE: Record<SharePlace, string> = {
  cloud: "Opens in any browser.",
  github: "Opens in Inspa, for people who can see the repository.",
};

/** Where the project's designs are kept. The daemon remembers it. */
export function PlaceChoice({ cmd, state }: { cmd: ShareCommands; state: ShareState }) {
  const choose = (place: SharePlace) =>
    cmd.choosePlace(place).then(
      (next) => {
        if (place === "github" && state.links.length) toast("Your links on Inspa Cloud still work. To see them here, choose Inspa Cloud again.");
        show({ is: "new" });
        shareStore.setState({ state: next });
      },
      (e: unknown) => toast(whyNot(e)),
    );
  if (state.githubOnly)
    return (
      <div className="ds-lab" data-testid="share-github-only">
        {"Kept in this project's GitHub"}
        <p className="ds-quiet">{state.githubOnly}</p>
      </div>
    );
  return (
    <div className="ds-lab">
      Where should it be kept?
      <Seg
        label="Where should it be kept?"
        value={state.place ?? null}
        onPick={(place) => void choose(place)}
        options={[
          ["cloud", "Inspa Cloud"],
          ["github", "This project's GitHub"],
        ]}
        testId="share-place"
      />
      {state.place ? (
        <p className="ds-quiet">{WHERE[state.place]}</p>
      ) : (
        <>
          <p className="ds-quiet">{`Inspa Cloud: ${WHERE.cloud}`}</p>
          <p className="ds-quiet">{`This project's GitHub: ${WHERE.github}`}</p>
        </>
      )}
    </div>
  );
}

/** What can't be undone once it is sent: whose data is in it. */
export function WhatPeopleSee({ state }: { state: ShareState }) {
  return (
    <div className="sh-note">
      <b>What people see</b>
      {state.buildsWithData
        ? "Your app as it looks now, including data its pages load when they're built. Check for anything private first."
        : "Your app as it looks now. The link can't reach your server, so pages show sample data or stay empty."}
    </div>
  );
}

export function LeftOut({ pages, where }: { pages: readonly string[]; where: string }) {
  return pages.length ? (
    <p className="sh-note sh-left" role="status">
      {`Not ${where}: ${pages.join(", ")}. ${pages.length === 1 ? "That page needs" : "Those pages need"} your app's server.`}
    </p>
  ) : null;
}

const withoutIds = (pages: readonly (SharePage & { id: string })[]): SharePage[] => pages.map(({ id: _, ...p }) => p);

/** Which pages a new link gets: all of them, until the person chooses. */
export function usePagePick(): { chosen: SharePage[]; field: ReactNode; none: ReactNode } {
  const pages = sharePages(useDoc((s) => s.frames));
  const [which, setWhich] = useState<"all" | "some">("all");
  const [left, setLeft] = useState<readonly string[]>([]);
  const chosen = withoutIds(which === "all" ? pages : pages.filter((p) => !left.includes(p.id)));
  const field =
    pages.length > 1 ? (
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
          <PageList pages={pages} checked={(id) => !left.includes(id)} onCheck={(id, on) => setLeft((l) => (on ? l.filter((x) => x !== id) : [...l, id]))} />
        ) : null}
      </div>
    ) : null;
  return { chosen, field, none: pages.length ? null : <p className="ds-quiet">No pages to share yet.</p> };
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

/** Sends the pages the link has. New ones are left unticked, and when Inspa can't tell which it has, it asks first. */
export function Update({ has, onSend }: { has: SharedPages | undefined; onSend: (pages: SharePage[], note: string) => void }) {
  const pages = sharePages(useDoc((s) => s.frames));
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [open, setOpen] = useState(false);
  const match = has ? linkPicks(pages, has) : null;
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
    onSend(withoutIds(chosen), note);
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
