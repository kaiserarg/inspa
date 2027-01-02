/**
 * News from the project's links: comments somebody else wrote that the person hasn't seen. The editor looks every few
 * minutes and when the window comes back, never while it is hidden. What was there at the first look isn't news, nor are
 * one's own comments. What was seen is kept across starts (ui `keptView.ts`), by the account that saw it.
 */
import type { LinkComment, SharedLinkDetail, ShareState } from "@inspa/protocol";
import { createStore } from "zustand/vanilla";
import type { ShareCommands } from "../stores.js";
import { shareStore } from "./store.js";

export const NEWS_EVERY_MS = 3 * 60_000;
/** Coming back to the window twice in a moment is one look. */
const AGAIN_MS = 10_000;
/** The most recently changed links that are looked into. */
const MOST_LINKS = 30;
const KEY = "inspa.share.seen";

export interface LinkNews {
  link: string;
  title: string;
  comments: LinkComment[];
}

/** The news not yet seen, by link. Share has its dot while there is any. */
export const newsStore = createStore<{ fresh: Record<string, LinkNews> }>(() => ({ fresh: {} }));

interface Seen {
  by: string;
  /** The comments seen, by link. */
  links: Record<string, string[]>;
}

function load(): Seen | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as Seen | null;
    return kept && typeof kept.by === "string" && typeof kept.links === "object" && kept.links ? kept : null;
  } catch {
    return null;
  }
}

function save(seen: Seen): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(seen));
  } catch {
    // No storage: news is only kept while this page is open.
    memory = seen;
  }
}
let memory: Seen | null = null;
const kept = () => load() ?? memory;

/** The link whose comments are on screen. */
let watched: string | null = null;
/** What a message has already said, until the next start. */
const said = new Set<string>();

function markSeen(link: SharedLinkDetail): void {
  const seen = kept();
  if (seen) save({ ...seen, links: { ...seen.links, [link.id]: link.thread.map((c) => c.id) } });
  const { [link.id]: _, ...fresh } = newsStore.getState().fresh;
  newsStore.setState({ fresh });
}

/** The comments of `link` are on screen, so they are seen; returns what to call once they aren't. */
export function watchComments(link: SharedLinkDetail): () => void {
  watched = link.id;
  markSeen(link);
  return () => {
    if (watched === link.id) watched = null;
  };
}

/** Forgets what this page was told. Nothing kept is touched. */
export function resetNews(): void {
  said.clear();
  watched = null;
  memory = null;
  newsStore.setState({ fresh: {} });
}

const mine = (c: LinkComment, account: NonNullable<ShareState["account"]>) => c.byOwner || (!!account.name && c.author === account.name);

/** The message for what is new: one, however much. */
export function newsText(news: readonly LinkNews[]): string {
  const comments = news.flatMap((n) => n.comments);
  if (news.length > 1) return `${comments.length} new comments on ${news.length} links`;
  const { title } = news[0]!;
  const authors = new Set(comments.map((c) => c.author));
  return authors.size === 1 ? `${comments[0]!.author} commented on ${title}` : `${comments.length} new comments on ${title}`;
}

/**
 * One look. `announce` gets the news no message has said yet, unless the window is hidden by then. Offline or signed
 * out, it says nothing.
 */
export async function lookForNews(cmd: ShareCommands, announce: (news: LinkNews[]) => void): Promise<void> {
  const state = await cmd.state().catch(() => null);
  if (!state) return;
  shareStore.setState({ state });
  const { account } = state;
  if (!account) return void newsStore.setState({ fresh: {} });
  // The links couldn't be read: an empty list now would make everything on them news later.
  if (state.problem) return;
  const by = account.email ?? account.name ?? "";
  const before = kept();
  const first = before?.by !== by;
  const links = state.links.slice(0, MOST_LINKS);
  const into = links.filter((l) => first || (!l.off && l.comments && (l.openComments > 0 || !!before?.links[l.id]?.length)));
  const read = await Promise.all(into.map((l) => cmd.read(l.id).catch(() => null)));
  // Signed out, or somebody else signed in, while the links were read.
  const now = shareStore.getState().state?.account;
  if (!now || (now.email ?? now.name ?? "") !== by) return;
  if (first) {
    // All of it or nothing: what is missed here would be news at the next look.
    if (read.some((l) => !l)) return;
    save({ by, links: Object.fromEntries(read.map((l) => [l!.id, l!.thread.map((c) => c.id)])) });
    return void newsStore.setState({ fresh: {} });
  }
  // Read again: comments may have been on screen meanwhile.
  const seen = kept()!;
  const listed = new Set(state.links.map((l) => l.id));
  save({ by, links: Object.fromEntries(Object.entries(seen.links).filter(([id]) => listed.has(id))) });
  const was = newsStore.getState().fresh;
  const fresh: Record<string, LinkNews> = {};
  into.forEach((l, i) => {
    const link = read[i];
    if (!link) {
      if (was[l.id]) fresh[l.id] = was[l.id]!;
      return;
    }
    if (watched === link.id) return markSeen(link);
    const known = new Set(seen.links[link.id]);
    const comments = link.thread.filter((c) => !known.has(c.id) && !c.resolved && !mine(c, account));
    if (comments.length) fresh[link.id] = { link: link.id, title: link.title, comments };
  });
  newsStore.setState({ fresh });
  if (document.hidden) return;
  const news = Object.values(fresh).flatMap((n) => {
    const comments = n.comments.filter((c) => !said.has(`${n.link}/${c.id}`));
    return comments.length ? [{ ...n, comments }] : [];
  });
  if (!news.length) return;
  for (const n of news) for (const c of n.comments) said.add(`${n.link}/${c.id}`);
  announce(news);
}

/** Looks now, every few minutes, when the window comes back and when someone signs in; returns what stops it. */
export function watchNews(cmd: ShareCommands, announce: (news: LinkNews[]) => void): () => void {
  let busy = false;
  let last = Number.NEGATIVE_INFINITY;
  let stopped = false;
  const look = async () => {
    if (busy || stopped || document.hidden) return;
    busy = true;
    last = Date.now();
    await lookForNews(cmd, (news) => void (stopped || announce(news))).catch(() => undefined);
    busy = false;
  };
  const back = () => void (Date.now() - last < AGAIN_MS || look());
  const timer = setInterval(() => void look(), NEWS_EVERY_MS);
  window.addEventListener("focus", back);
  document.addEventListener("visibilitychange", back);
  const unsubscribe = shareStore.subscribe((s, prev) => {
    const signedIn = !!s.state?.account;
    if (signedIn === !!prev.state?.account) return;
    if (!signedIn) newsStore.setState({ fresh: {} });
    else void look();
  });
  void look();
  return () => {
    stopped = true;
    clearInterval(timer);
    window.removeEventListener("focus", back);
    document.removeEventListener("visibilitychange", back);
    unsubscribe();
  };
}
