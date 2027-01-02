import type { LinkComment, SharedLink, SharedLinkDetail, ShareState } from "@inspa/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShareCommands } from "../stores.js";
import { lookForNews, type LinkNews, NEWS_EVERY_MS, newsStore, newsText, resetNews, watchComments, watchNews } from "./news.js";
import { shareStore } from "./store.js";

const said = (id: string, more: Partial<LinkComment> = {}): LinkComment => ({
  id,
  version: 1,
  parent: null,
  author: "Ana",
  body: "Bigger",
  page: "/",
  place: null,
  resolved: false,
  at: 1,
  ...more,
});

/** A cloud with the links given: their threads can be changed between looks. */
function cloud() {
  const threads: Record<string, LinkComment[]> = {};
  const now = { account: { name: "Bo", email: "bo@inspa.invalid" } as ShareState["account"], problem: null as string | null, down: false, off: false };
  const link = (id: string) =>
    ({
      id,
      title: id === "a" ? "Reminders" : "Invoices",
      off: now.off,
      comments: true,
      openComments: threads[id]!.filter((c) => !c.parent && !c.resolved).length,
    }) as SharedLink;
  const read = vi.fn(async (id: string) => {
    if (now.down) throw new Error("offline");
    return { ...link(id), thread: [...threads[id]!] } as SharedLinkDetail;
  });
  const cmd = {
    read,
    state: async () => ({ account: now.account, problem: now.problem, links: now.account && !now.problem ? Object.keys(threads).map(link) : [] }) as ShareState,
  } as unknown as ShareCommands;
  const told: LinkNews[][] = [];
  const look = () => lookForNews(cmd, (n) => void told.push(n));
  return { threads, now, cmd, read, told, look, texts: () => told.map(newsText) };
}

const unseen = () => Object.values(newsStore.getState().fresh).flatMap((n) => n.comments.map((c) => c.id));
let hidden = false;
const listeners = new Map<string, () => void>();

beforeEach(() => {
  const values = new Map<string, string>();
  hidden = false;
  listeners.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v) });
  const on = { addEventListener: (n: string, f: () => void) => listeners.set(n, f), removeEventListener: (n: string) => listeners.delete(n) };
  vi.stubGlobal("window", on);
  vi.stubGlobal("document", {
    ...on,
    get hidden() {
      return hidden;
    },
  });
  resetNews();
  shareStore.setState({ state: null });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("news from the links", () => {
  it("is what came after the first look, said once", async () => {
    const c = cloud();
    c.threads.a = [said("old")];
    await c.look();
    expect([c.texts(), unseen()]).toEqual([[], []]);
    c.threads.a.push(said("c1"));
    await c.look();
    await c.look();
    expect(c.texts()).toEqual(["Ana commented on Reminders"]);
    expect(unseen()).toEqual(["c1"]);
  });

  it.each([
    ["one's own comment, by name", [said("n", { author: "Bo" })]],
    ["one's own comment, marked as the owner's", [said("n", { author: "Bo B", byOwner: true })]],
    ["one already marked done", [said("n", { resolved: true })]],
  ])("is not %s", async (_, more) => {
    const c = cloud();
    c.threads.a = [said("old")];
    await c.look();
    c.threads.a.push(...more);
    await c.look();
    expect([c.texts(), unseen()]).toEqual([[], []]);
  });

  it("puts several comments into one message", async () => {
    const c = cloud();
    c.threads.a = [];
    c.threads.b = [];
    await c.look();
    c.threads.a.push(said("c1"), said("c2", { author: "Theo" }));
    await c.look();
    c.threads.a.push(said("c3"));
    c.threads.b.push(said("d1"));
    await c.look();
    expect(c.texts()).toEqual(["2 new comments on Reminders", "2 new comments on 2 links"]);
  });

  it("finds an answer under a comment that is done", async () => {
    const c = cloud();
    c.threads.a = [said("old", { resolved: true })];
    await c.look();
    c.threads.a.push(said("r", { parent: "old" }));
    await c.look();
    expect(unseen()).toEqual(["r"]);
  });

  it("does not come back once seen, also after another start", async () => {
    const c = cloud();
    c.threads.a = [];
    await c.look();
    c.threads.a.push(said("c1"));
    await c.look();
    watchComments({ id: "a", thread: c.threads.a } as SharedLinkDetail)();
    expect(unseen()).toEqual([]);
    resetNews();
    await c.look();
    expect([c.told.length, unseen()]).toEqual([1, []]);
  });

  it("says again after another start what was never opened", async () => {
    const c = cloud();
    c.threads.a = [];
    await c.look();
    c.threads.a.push(said("c1"));
    await c.look();
    resetNews();
    await c.look();
    expect(c.told).toHaveLength(2);
  });

  it("says nothing about comments that are on screen", async () => {
    const c = cloud();
    c.threads.a = [];
    await c.look();
    const leave = watchComments({ id: "a", thread: [] as LinkComment[] } as SharedLinkDetail);
    c.threads.a.push(said("c1"));
    await c.look();
    leave();
    await c.look();
    expect([c.told, unseen()]).toEqual([[], []]);
  });

  it.each([
    ["offline", (c: ReturnType<typeof cloud>) => void (c.now.problem = "Inspa Cloud isn't answering.")],
    ["signed out", (c: ReturnType<typeof cloud>) => void (c.now.account = null)],
    ["a link that can't be read", (c: ReturnType<typeof cloud>) => void (c.now.down = true)],
  ])("is silent when %s, and the first look waits", async (_, break_) => {
    const c = cloud();
    c.threads.a = [said("old")];
    const { account } = c.now;
    break_(c);
    await c.look();
    Object.assign(c.now, { account, problem: null, down: false });
    await c.look();
    expect([c.told, unseen()]).toEqual([[], []]);
  });

  it("starts anew for another account", async () => {
    const c = cloud();
    c.threads.a = [];
    await c.look();
    c.threads.a.push(said("c1"));
    c.now.account = { name: "Cy", email: "cy@inspa.invalid" };
    await c.look();
    expect([c.told, unseen()]).toEqual([[], []]);
  });

  it("looks every few minutes and when the window comes back, never while it is hidden", async () => {
    vi.useFakeTimers();
    const c = cloud();
    c.threads.a = [said("old")];
    const stop = watchNews(c.cmd, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(c.read).toHaveBeenCalledTimes(1);
    hidden = true;
    await vi.advanceTimersByTimeAsync(3 * NEWS_EVERY_MS);
    listeners.get("focus")!();
    await vi.advanceTimersByTimeAsync(0);
    expect(c.read).toHaveBeenCalledTimes(1);
    hidden = false;
    listeners.get("visibilitychange")!();
    await vi.advanceTimersByTimeAsync(0);
    expect(c.read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(NEWS_EVERY_MS);
    expect(c.read).toHaveBeenCalledTimes(3);
    stop();
    await vi.advanceTimersByTimeAsync(NEWS_EVERY_MS);
    expect(c.read).toHaveBeenCalledTimes(3);
    expect(listeners.size).toBe(0);
  });
});
