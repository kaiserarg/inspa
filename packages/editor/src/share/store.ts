/**
 * What Share knows: who is signed in, the project's links, and the one that is being made. It outlives the menu: closing
 * that stops nothing, and a link that is ready while it is closed says so in a toast.
 */
import type { SharedLinkDetail, SharedPages, SharePage, ShareState } from "@inspa/protocol";
import { createStore } from "zustand/vanilla";
import { appPages } from "../drafts/PrototypeCard.js";
import type { Frame } from "../doc.js";
import type { ShareCommands } from "../stores.js";
import { toast } from "../surfaces/toasts.js";

export type ShareView = { is: "links" } | { is: "new" } | { is: "link"; id: string };

interface ShareData {
  /** Null until the daemon has answered. */
  state: ShareState | null;
  view: ShareView;
  /** The open link, once it is read. */
  link: SharedLinkDetail | null;
  /** What is being made ("Making your link"). */
  busy: string | null;
  error: string | null;
  /** Pages the last link couldn't hold. */
  leftOut: string[];
  /** A link from Inspa Cloud held what people should look at, so this server keeps one: Share asks for it. */
  asksAbout: boolean;
}

const START: ShareData = { state: null, view: { is: "links" }, link: null, busy: null, error: null, leftOut: [], asksAbout: false };
export const shareStore = createStore<ShareData>(() => START);
const set = shareStore.setState;

export const whyNot = (e: unknown) => (e instanceof Error && e.message ? e.message : "Something went wrong. Try again.");

/** A failed look changes nothing: the next one tries again. */
export async function loadShare(cmd: ShareCommands): Promise<void> {
  const state = await cmd.state().catch(() => null);
  if (state) set({ state });
  if (state?.links.some(holdsAbout)) set({ asksAbout: true });
}

export const holdsAbout = (link: { about?: string }) => typeof link.about === "string";

export const show = (view: ShareView) => set({ view, link: null, error: null, leftOut: [] });

/** Takes the link as it is now, in the list too. */
export function keep(link: SharedLinkDetail): void {
  const { state, view } = shareStore.getState();
  const { thread: _thread, versions: _versions, verdicts: _verdicts, ...row } = link;
  if (holdsAbout(link)) set({ asksAbout: true });
  if (state)
    set({ state: { ...state, links: state.links.some((l) => l.id === row.id) ? state.links.map((l) => (l.id === row.id ? row : l)) : [row, ...state.links] } });
  if (view.is === "link" && view.id === link.id) set({ link });
}

/** The pages a link can hold: the app's own, at the size they have on the canvas. */
export const sharePages = (frames: readonly Frame[]): (SharePage & { id: string })[] =>
  appPages(frames).flatMap((f) => {
    if (!f.src || f.draft) return [];
    const { pathname, search } = new URL(f.src, "http://app");
    return [{ id: f.id, name: f.name, route: `${pathname}${search}`, width: f.w, height: f.h }];
  });

/** A route as both sides write it: a link may name `/about` as `/about.html`, and may drop the query. */
function routeParts(route: string): { path: string; query: string } {
  const { pathname, search } = new URL(route, "http://app");
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Not encoded text: it stays as it is.
  }
  return { path: path.replace(/(index)?\.html?$/, "").replace(/\/+$/, "") || "/", query: search };
}

/** Which of the canvas's pages a link has, and how many of the link's pages the canvas no longer has. */
export function linkPicks(pages: readonly (SharePage & { id: string })[], inLink: SharedPages): { chosen: Set<string>; lost: number } {
  const here = pages.map((p) => ({ id: p.id, name: p.name, ...routeParts(p.route) }));
  let rest = inLink.map((p) => ({ name: p.name, ...routeParts(p.route) }));
  const chosen = new Set<string>();
  type Page = (typeof rest)[number];
  const same = (a: Page, b: Page) => a.path === b.path && a.query === b.query;
  // The surest match first, over all pages, so that a weaker one never takes another's page.
  for (const fits of [(a: Page, b: Page) => same(a, b) && a.name === b.name, (a: Page, b: Page) => !a.query && a.path === b.path && a.name === b.name, same])
    rest = rest.filter((want) => {
      const found = here.find((p) => !chosen.has(p.id) && fits(want, p));
      if (found) chosen.add(found.id);
      return !found;
    });
  return { chosen, lost: rest.length };
}

/** The page on the canvas a comment is about. */
export function pageOf(frames: readonly Frame[], route: string): Frame | undefined {
  const plain = (r: string) =>
    r
      .replace(/[?#].*$/, "")
      .replace(/index\.html?$/, "")
      .replace(/\/+$/, "") || "/";
  return appPages(frames).find((f) => f.src && !f.draft && plain(new URL(f.src, "http://app").pathname) === plain(route));
}

/** Makes a link, or the next version of one. `watched`: whether the menu is open, asked when it ends. */
export async function makeLink(cmd: ShareCommands, opts: Parameters<ShareCommands["create"]>[0], watched: () => boolean): Promise<void> {
  if (shareStore.getState().busy) return;
  set({ busy: opts.link ? "Updating the link" : "Creating your link", error: null, leftOut: [] });
  try {
    const { link, leftOut } = await cmd.create(opts);
    set({ busy: null, view: { is: "link", id: link.id }, leftOut });
    keep(link);
    if (!watched()) toast(opts.link ? "Updated the link" : "Your link is ready", { action: { label: "Copy link", run: () => void copyLink(link.url) } });
  } catch (e) {
    set({ busy: null, error: whyNot(e) });
    if (!watched()) toast(opts.link ? "Couldn't update the link" : "Couldn't create the link");
  }
}

/**
 * Keeps the design in the project's GitHub. `copy`: its address goes to the clipboard once it is there, unless the
 * person went on to something else.
 */
export async function sendToGithub(cmd: ShareCommands, opts: Parameters<ShareCommands["sendGithub"]>[0], copy: boolean, watched: () => boolean): Promise<void> {
  if (shareStore.getState().busy) return;
  set({ busy: copy ? "Creating your link" : "Updating the link", error: null, leftOut: [] });
  const sent = cmd.sendGithub(opts);
  const address = sent.then(({ share }) => {
    if (!share.link || !watched()) throw new Error("Nothing to copy");
    return share.link.url;
  });
  const copied = copy ? copyWhenThere(address) : address.then(() => false).catch(() => false);
  try {
    const { share, leftOut } = await sent;
    const url = share.link?.url;
    set({ busy: null, leftOut });
    if (await copied) toast("Copied the link");
    else if (!watched())
      toast(copy ? "Your link is ready" : "Updated the link", url ? { action: { label: "Copy link", run: () => void copyLink(url) } } : undefined);
  } catch (e) {
    set({ busy: null, error: whyNot(e) });
    if (!watched()) toast(copy ? "Couldn't create the link" : "Couldn't update the link");
  }
}

/** Some browsers let a page copy only at a press, so the clipboard is asked right away and given the address later. */
async function copyWhenThere(address: Promise<string>): Promise<boolean> {
  const text = address.then((url) => new Blob([url], { type: "text/plain" }));
  text.catch(() => {}); // the caller hears of it from the send itself
  try {
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
    return true;
  } catch {
    return false;
  }
}

export const copyLink = (url: string) =>
  navigator.clipboard.writeText(url).then(
    () => toast("Copied the link"),
    () => toast("Couldn't copy the link"),
  );
