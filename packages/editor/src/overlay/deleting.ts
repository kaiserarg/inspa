/**
 * Deleting elements (Delete, the bars' and menus' Delete, Cut), and what is picked until the page shows it.
 *
 * - What is being deleted stays picked until the code is written, so a question about it can be answered; then nothing
 *   is, as the next element can now be written at its place in the code, where looking for it again would pick that one.
 *   See {@link deleteSelection}.
 * - Something else picked meanwhile stays picked. It is known by where it was written before, and the delete moves those
 *   places, often onto a neighbour of the same kind. So each frame's boxes are held against the last ones from before
 *   the delete, to find where each element went. See {@link createDeletes}.
 */
import type { MarkBox } from "@inspa/protocol";
import { afterDelete, siteOf, writtenAfter, type BoxTree } from "./hit.js";
import type { ElementRef, OverlayStore } from "./selection.js";

/** The selections being deleted. One is known by its array: picking anything, the same elements too, makes another. */
const going = new WeakMap<readonly ElementRef[], { over: boolean }>();

/** `sel` is being deleted: nothing else is done to it, and it isn't looked for in what the page draws meanwhile. */
export const isGoing = (sel: readonly ElementRef[]): boolean => going.get(sel)?.over === false;

/** `now` is the selection `was`, where another delete moved it: it is being deleted if `was` is. */
export function stillGoing(was: readonly ElementRef[], now: readonly ElementRef[]): void {
  const its = going.get(was);
  if (its) going.set(now, its);
}

/** Deletes `sel` with `run`, which answers null when it was left for the chat. What was picked meanwhile stays picked. */
export async function deleteSelection(store: OverlayStore, sel: readonly ElementRef[], run: () => Promise<string | null>): Promise<string | null> {
  const its = { over: false };
  going.set(sel, its);
  try {
    const message = await run();
    if (message !== null && going.get(store.getState().selection) === its) store.getState().select(null);
    return message;
  } finally {
    its.over = true;
  }
}

/** How long a page that ran new code may take to draw it, and how long one may take to run it. */
const DRAWS_MS = 4000;
const RUNS_MS = 15_000;

type Place = Pick<ElementRef, "src" | "nth" | "usage" | "sites">;

interface Delete {
  /** Where the deleted elements are written or used. Moved along when an earlier delete is drawn. */
  sites: readonly string[];
  written: boolean;
  drawn?: boolean;
  /** The frame has run new code since it was asked: before that it can't be drawn. */
  ran: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/** The index in a frame's new boxes of what was picked at `e`; null when it was deleted, or nothing tells where it is. */
export type Followed = (e: Place) => number | null;

export interface Deletes {
  /** A delete was asked for; `done` is its answer (null: it isn't made now). */
  ask(sites: readonly string[], done: Promise<unknown>): void;
  /**
   * New boxes of a frame. "same": no delete is drawn in them that wasn't before. "hold": they look like one is, but the page
   * hasn't said that it ran new code (a scroll looks like that too): the next ones tell. "unclear": it ran new code, and
   * they don't tell whether a delete is drawn. Else where everything went, said once.
   */
  drawn(frameId: string, tree: BoxTree): "same" | "hold" | "unclear" | Followed;
  /** The frame ran new code, or its page loaded again. */
  ran(frameId: string): void;
  /** Whether a delete may be drawn in this frame at any moment. */
  waiting(frameId: string): boolean;
  /** Whether nothing tells what is at a place in the last boxes: they may have a delete drawn in them. */
  unclear(frameId: string): boolean;
}

export interface DeletesHost {
  /** The boxes of each frame now. */
  trees(): Iterable<readonly [string, BoxTree]>;
  /** The page has drawn every delete asked for, and all are written: what is picked in this frame is where it says. */
  settled(frameId: string): void;
  /** A frame never showed a delete that was written: what `moved` says yes to can be another element by now. */
  lost(frameId: string, moved: (e: Place) => boolean): void;
}

export function createDeletes({ trees, settled, lost }: DeletesHost): Deletes {
  const frames = new Map<string, { was: BoxTree; asked: Delete[]; unclear: boolean }>();
  /** The deletes of each frame since its places were last settled, and the ones of them still to be answered or drawn. */
  const open = new Map<string, { all: Delete[]; left: Set<Delete> }>();
  const close = (frameId: string, d: Delete) => {
    const its = open.get(frameId);
    if (!its?.left.delete(d) || its.left.size) return;
    open.delete(frameId);
    const made = its.all.filter((o) => o.written);
    // One that never showed leaves nothing certain, and with none made nothing moved.
    if (made.length && made.every((o) => o.drawn)) settled(frameId);
  };
  const drop = (frameId: string, d: Delete) => {
    clearTimeout(d.timer);
    const f = frames.get(frameId);
    if (!f) return;
    f.asked = f.asked.filter((o) => o !== d);
    if (!f.asked.length) frames.delete(frameId);
  };
  const wait = (frameId: string, d: Delete) => {
    clearTimeout(d.timer);
    d.timer = setTimeout(
      () => {
        if (!frames.get(frameId)?.asked.includes(d)) return;
        drop(frameId, d);
        lost(frameId, (e) => d.sites.some((s) => [e.src, e.usage, ...(e.sites ?? [])].some((at) => at && (at === s || writtenAfter(at, s)))));
        close(frameId, d);
      },
      d.ran ? DRAWS_MS : RUNS_MS,
    );
  };
  const site = (b: MarkBox | undefined) => (b ? siteOf(b) : undefined);

  return {
    ask(sites, done) {
      const mine: [string, Delete][] = [];
      for (const [id, tree] of trees()) {
        if (!tree.nodes.some((n) => sites.includes(siteOf(n.box)))) continue;
        const d: Delete = { sites, written: false, ran: false };
        const f = frames.get(id) ?? { was: tree, asked: [], unclear: false };
        f.asked.push(d);
        const its = open.get(id) ?? { all: [], left: new Set() };
        its.all.push(d);
        its.left.add(d);
        open.set(id, its);
        frames.set(id, f);
        mine.push([id, d]);
      }
      const end = (made: boolean) => {
        for (const [id, d] of mine) {
          d.written = made;
          if (!made) drop(id, d);
          if (frames.get(id)?.asked.includes(d)) wait(id, d);
          else close(id, d);
        }
      };
      done.then(
        (answer) => end(answer !== null),
        () => end(false),
      );
    },
    drawn(frameId, tree) {
      const f = frames.get(frameId);
      if (!f) return "same";
      const { was, asked } = f;
      f.unclear = false;
      const ran = asked.some((d) => d.ran);
      // Several can be drawn at once.
      for (let n = 1; n <= asked.length; n++) {
        const to = afterDelete(
          was,
          tree,
          asked.slice(0, n).flatMap((d) => d.sites),
        );
        if (to === "same") {
          f.was = tree;
          return "same";
        }
        // With more to come, what came into view looks like one that isn't deleted yet.
        if (!to || (asked.length > 1 && was.nodes.filter((b) => to(b.i) !== null).length !== tree.nodes.length)) continue;
        if (!ran) return "hold";
        const drawn = asked.slice(0, n);
        for (const d of drawn) {
          d.drawn = true;
          drop(frameId, d);
        }
        // Once the caller has moved what is picked.
        queueMicrotask(() => {
          for (const d of drawn) if (d.written) close(frameId, d);
        });
        f.was = tree;
        for (const d of f.asked)
          d.sites = d.sites.map((s) => {
            const i = was.nodes.find((b) => siteOf(b.box) === s)?.i;
            const now = i === undefined ? null : to(i);
            return (now !== null && site(tree.nodes[now]?.box)) || s;
          });
        const node = (e: Place) => was.nodes.filter((b) => b.box.src === e.src)[e.nth];
        return (e: Place) => {
          const n = node(e);
          return n ? to(n.i) : null;
        };
      }
      if (!ran) {
        f.was = tree;
        return "same";
      }
      f.unclear = true;
      return "unclear";
    },
    ran(frameId) {
      for (const d of frames.get(frameId)?.asked ?? []) {
        d.ran = true;
        if (d.written) wait(frameId, d);
      }
    },
    waiting: (frameId) => frames.has(frameId),
    unclear: (frameId) => !!frames.get(frameId)?.unclear,
  };
}
