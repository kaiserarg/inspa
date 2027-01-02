/**
 * The comments of reviewer mode: what is on the pull request, the person's own drafts, and what they are doing with
 * them. Every change to a draft is kept on their computer at once, through a {@link CommentsHost}.
 */
import type { OutgoingComments, PinDraft, PinnedComments, PinPlace, Verdict } from "@inspa/protocol";
import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { PageTalk, Seen } from "./pageTalk.js";

/** What the page's server does. Each rejects with a sentence for the person, a {@link CommentsProblem}. */
export interface CommentsHost {
  load(): Promise<PinnedComments>;
  save(draft: PinDraft): Promise<unknown>;
  remove(id: string): Promise<unknown>;
  verdict(is: Verdict | null): Promise<unknown>;
  outgoing(): Promise<OutgoingComments>;
  send(digest: string): Promise<unknown>;
}

export class CommentsProblem extends Error {
  override name = "CommentsProblem";
  constructor(
    message: string,
    /** Signing in to GitHub helps. */
    readonly signIn = false,
  ) {
    super(message);
  }
}
const problemOf = (e: unknown) => (e instanceof CommentsProblem ? e : new CommentsProblem("That didn't work. Try again."));

export type Draft = PinDraft & { tried?: true };

export interface CommentsState {
  on: Omit<PinnedComments, "drafts" | "verdict"> | null;
  drafts: readonly Draft[];
  verdict: PinnedComments["verdict"];
  /** The list is open. */
  open: boolean;
  /** The next press on a page puts a comment there. */
  picking: boolean;
  /** The one the person is at, in the list and on its page. */
  current: string | null;
  /** Before sending: what goes. `looking`: it is being put together. */
  send: null | "looking" | { out: OutgoingComments; busy: boolean };
  /** What went wrong with sending. */
  problem: CommentsProblem | null;
  /** Something the person wrote isn't kept. */
  unsaved: string | null;
  /** For a moment after sending. */
  sent: boolean;
  seen: Readonly<Record<string, Seen>>;
  /** The address each page opened with. */
  homes: Readonly<Record<string, string>>;
}

export type Comments = ReturnType<typeof createComments>;

export function createComments(host: CommentsHost) {
  const store = createStore<CommentsState>(() => ({
    on: null,
    drafts: [],
    verdict: null,
    open: false,
    picking: false,
    current: null,
    send: null,
    problem: null,
    unsaved: null,
    sent: false,
    seen: {},
    homes: {},
  }));
  const { setState: set, getState: get } = store;
  const talks = new Map<string, PageTalk>();

  /** Drafts that changed since they were kept. */
  const dirty = new Set<string>();
  /** Everything that is kept goes one after the other, so that the newest wins. */
  let line: Promise<unknown> = Promise.resolve();
  /** What couldn't be kept, a draft by its id, and why. */
  const failed = new Map<string, string>();
  const keep = (what: string, work: () => Promise<unknown>) => {
    line = line
      .then(work)
      .then(
        () => void failed.delete(what),
        (e: unknown) => void failed.set(what, problemOf(e).message),
      )
      .then(() => set({ unsaved: [...failed.values()][0] ?? null }));
  };
  const saveDraft = (id: string) => {
    if (dirty.has(id)) return;
    dirty.add(id);
    keep(id, async () => {
      dirty.delete(id);
      const d = get().drafts.find((x) => x.id === id);
      if (!d) return;
      // One without words is nothing to keep, and may have had some.
      await (d.text.trim() ? host.save({ id: d.id, place: d.place, version: d.version, text: d.text }) : host.remove(id));
    });
  };

  /** Counts what the person does to their drafts. */
  let acts = 0;
  let loads = 0;
  const load = async (): Promise<void> => {
    await line;
    const mine = ++loads;
    const before = acts;
    let got: PinnedComments;
    try {
      got = await host.load();
    } catch {
      return; // it looks again later
    }
    if (mine !== loads) return;
    // They went on writing meanwhile, and this is how it was before.
    if (acts !== before) return load();
    const { drafts, verdict, ...on } = got;
    set((s) => {
      // One without words yet is only here.
      const all = [...drafts, ...s.drafts.filter((d) => !d.text.trim() && !drafts.some((x) => x.id === d.id))];
      return { on, verdict, drafts: all, current: [...on.remarks, ...all].some((c) => c.id === s.current) ? s.current : null };
    });
  };

  return {
    store,
    load,
    /** Until everything that was written is kept. */
    flush: async () => {
      let now: unknown;
      while (now !== line) await (now = line);
    },
    talks,
    setSeen: (page: string, seen: Seen) => set((s) => ({ seen: { ...s.seen, [page]: seen } })),
    /** The page started again, or is gone. */
    forget: (page: string) =>
      set((s) => {
        const { [page]: _, ...seen } = s.seen;
        return { seen };
      }),
    pick: (picking: boolean) => set((s) => ({ picking, open: s.open || picking, send: null })),
    toggle: () => set((s) => ({ open: !s.open, picking: false })),
    choose: (current: string | null) => set((s) => ({ current, open: s.open || !!current, send: null })),
    setHome: (page: string, at: string) => set((s) => ({ homes: { ...s.homes, [page]: at } })),
    add(place: PinPlace, version: number) {
      acts++;
      const id = crypto.randomUUID();
      set((s) => ({
        drafts: [...s.drafts.filter((d) => d.text.trim()), { id, place, version, text: "" }],
        current: id,
        picking: false,
        open: true,
        send: null,
        sent: false,
      }));
    },
    write(id: string, text: string) {
      acts++;
      set((s) => ({ drafts: s.drafts.map((d) => (d.id === id ? { ...d, text } : d)) }));
      saveDraft(id);
    },
    remove(id: string) {
      acts++;
      set((s) => ({ drafts: s.drafts.filter((d) => d.id !== id), current: null }));
      keep(id, () => host.remove(id));
    },
    judge(is: Verdict | null) {
      acts++;
      const before = get().verdict;
      set({ verdict: is && { is }, sent: false });
      keep("verdict", () =>
        host.verdict(is).catch((e: unknown) => {
          set({ verdict: before });
          throw e;
        }),
      );
    },
    /** What would go, to look at first. */
    async look() {
      set({ send: "looking", problem: null, picking: false, sent: false });
      for (const id of failed.keys()) if (get().drafts.some((d) => d.id === id)) saveDraft(id);
      await line;
      if (get().unsaved) return set({ send: null });
      try {
        const out = await host.outgoing();
        if (get().send === "looking") set({ send: { out, busy: false } });
      } catch (e) {
        set({ send: null, problem: problemOf(e) });
      }
    },
    back: () => set({ send: null, problem: null }),
    async send() {
      const { send } = get();
      if (!send || send === "looking" || send.busy) return;
      set({ send: { ...send, busy: true }, problem: null });
      try {
        await host.send(send.out.digest);
        set({ sent: true });
      } catch (e) {
        set({ problem: problemOf(e) });
      }
      await load();
      set({ send: null });
    },
  };
}

/** Null: this design has no pull request to put comments on. */
export const CommentsContext = createContext<Comments | null>(null);
/** The file of each page of the design, by the id it has on the canvas. */
export const PageFiles = createContext<Readonly<Record<string, string>>>({});
export const useCommentsApi = () => useContext(CommentsContext)!;
export const useComments = <T>(pick: (s: CommentsState) => T): T => useStore(useCommentsApi().store, pick);
