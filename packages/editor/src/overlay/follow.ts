/**
 * Where an element is after an edit of its file. The page knows an element by the line it is written on, and an edit above
 * it (an undone delete, a duplicate) moves that line, often onto a neighbour of the same kind. So places are matched by
 * what is written there, which the page sends with each box: the text of the file, and a mark of the code at the place.
 *
 * While a delete is being written, deleting.ts decides instead: it knows what goes. And where a duplicate puts an element
 * and its copy, which read alike, the one who wrote it says ({@link DuplicatedText}).
 */
import type { DuplicatedText } from "./commands.js";
import { sitesOf, type BoxNode, type BoxTree } from "./hit.js";

interface Place {
  src: string;
  line: number;
  column: number;
  /** The text of the file it was read from. */
  rev: string;
  /** The code there: its first 64 characters, so what follows a short element too. */
  mark: string;
  /** An element written or used there. */
  node: BoxNode;
}

/** The places of one file on the page whose code is known, in the order they are written. */
interface Known {
  places: Place[];
  revs: Set<string>;
  bySrc: Map<string, Place[]>;
}

const NOTHING: Known = { places: [], revs: new Set(), bySrc: new Map() };

const split = (src: string) => {
  const [, file = src, line = "0", column = "0"] = /^(.*):(\d+):(\d+)$/.exec(src) ?? [];
  return { file, line: Number(line), column: Number(column) };
};

function into<K, V>(lists: Map<K, V[]>, key: K, value: V): void {
  const list = lists.get(key);
  if (list) list.push(value);
  else lists.set(key, [value]);
}

// A page has thousands of elements: what is read from its boxes is read once, and looked up from then on.
const knownIn = new WeakMap<BoxTree, Map<string, Known>>();

function placesIn(tree: BoxTree, file: string): Known {
  let files = knownIn.get(tree);
  if (!files) {
    knownIn.set(tree, (files = new Map()));
    for (const node of tree.nodes) {
      const { src, mark, usage, usageMark } = node.box;
      const add = (at: string | undefined, code: string | undefined) => {
        const [rev, text] = code?.split(".") ?? [];
        if (!at || !rev || !text) return;
        const { file: f, line, column } = split(at);
        let its = files!.get(f);
        if (!its) files!.set(f, (its = { places: [], revs: new Set(), bySrc: new Map() }));
        if (its.bySrc.get(at)?.some((p) => p.rev === rev)) return;
        const place = { src: at, line, column, rev, mark: text, node };
        its.places.push(place);
        its.revs.add(rev);
        into(its.bySrc, at, place);
      };
      add(src, mark);
      add(usage, usageMark);
    }
    for (const { places } of files.values()) places.sort((a, b) => a.line - b.line || a.column - b.column);
  }
  return files.get(file) ?? NOTHING;
}

/** Whether `now` shows another text of the file of `src` than `was` did. */
export function textChanged(was: BoxTree, now: BoxTree, src: string): boolean {
  const { file } = split(src);
  const { revs } = placesIn(was, file);
  return revs.size > 0 && [...placesIn(now, file).revs].some((rev) => !revs.has(rev));
}

/** Whether the page said what is written in the file of `src`, and doesn't now: it is still asking, just after a change. */
export function textUnknown(was: BoxTree, now: BoxTree, src: string): boolean {
  const { file } = split(src);
  return placesIn(was, file).places.length > 0 && !placesIn(now, file).places.length;
}

/** What is known of the changes since, other than from the page. */
export interface Written {
  duplicated?: readonly DuplicatedText[];
  wentBack?: boolean;
}

/** A file's places before and after a change of its text `rev`. */
interface Change {
  /** Those of another text than `rev`. */
  after: Place[];
  had: Map<string, Place[]>;
  has: Map<string, Place[]>;
  /** For each place before: the nearest one above and below it that is known in both texts, and how many lines it has moved. */
  above: Map<Place, number | undefined>;
  below: Map<Place, { place: Place; by: number } | undefined>;
}

const changes = new WeakMap<BoxTree, { now: BoxTree; of: Map<string, Change> }>();

function changeOf(was: BoxTree, now: BoxTree, file: string, rev: string): Change {
  let its = changes.get(was);
  if (its?.now !== now) changes.set(was, (its = { now, of: new Map() }));
  const key = `${rev} ${file}`;
  const known = its.of.get(key);
  if (known) return known;
  const before = placesIn(was, file).places;
  const after = placesIn(now, file).places.filter((p) => p.rev !== rev);
  const change: Change = { after, had: new Map(), has: new Map(), above: new Map(), below: new Map() };
  for (const p of before) into(change.had, p.mark, p);
  for (const p of after) into(change.has, p.mark, p);
  const moved = (p: Place) => {
    const to = change.has.get(p.mark);
    return to?.length === 1 && change.had.get(p.mark)!.length === 1 ? to[0]!.line - p.line : undefined;
  };
  let above: number | undefined;
  for (const p of before) {
    change.above.set(p, above);
    above = moved(p) ?? above;
  }
  let below: { place: Place; by: number } | undefined;
  for (let i = before.length - 1; i >= 0; i--) {
    const p = before[i]!;
    change.below.set(p, below);
    const by = moved(p);
    if (by !== undefined) below = { place: p, by };
  }
  its.of.set(key, change);
  return change;
}

const within = (tree: BoxTree, n: BoxNode, src: string): boolean => {
  for (let at: BoxNode | undefined = n; at; at = at.parent === null ? undefined : tree.nodes[at.parent]) if (at !== n && at.box.src === src) return true;
  return false;
};

/**
 * Where what is written at `src` in `was` is written in `now`; null when it is gone or nothing tells it from a neighbour,
 * undefined when the pages don't say what is written there. `duplicated`: what the last duplicates wrote;
 * `wentBack`: the change can be an undo.
 */
export function placeAfter(was: BoxTree, now: BoxTree, src: string, { duplicated = [], wentBack = false }: Written = {}): string | null | undefined {
  const { file } = split(src);
  const me = placesIn(was, file).bySrc.get(src)?.[0];
  const all = placesIn(now, file);
  if (!me || !all.places.length) return undefined;
  // The same text, or an element the page didn't draw again.
  if (all.bySrc.get(src)?.some((p) => p.rev === me.rev) || (all.revs.size === 1 && all.revs.has(me.rev))) return src;
  // A duplicate drawn, undone or done again: both texts are known, so nothing has to be worked out.
  for (const { before, after, moved } of duplicated) {
    const one = me.rev === before && all.revs.has(after) && moved.find((m) => m.from === src);
    if (one) return one.to;
    const back = me.rev === after && all.revs.has(before) && moved.find((m) => m.to === src || m.copy === src);
    if (back) return back.to === src ? back.from : null;
  }
  const change = changeOf(was, now, file, me.rev);
  // Its mark can cover its copy too. Undo (and more with it) takes that away, and then it looks like one edited where it is.
  if (wentBack && !change.has.has(me.mark) && duplicated.some((d) => d.after === me.rev && d.moved.some((m) => m.to === src))) return null;
  const to = byMarks(was, now, me, change);
  // A copy starts as its original did, which can read otherwise now: it was not there before.
  const copy = duplicated.some((d) => d.after !== me.rev && all.revs.has(d.after) && d.moved.some((m) => m.copy === to));
  return copy ? null : to;
}

function byMarks(was: BoxTree, now: BoxTree, me: Place, change: Change): string | null | undefined {
  const { after, had, has } = change;
  const src = me.src;
  const by = (lines: number) => `${split(src).file}:${me.line + lines}:${me.column}`;
  const alike = had.get(me.mark)!;
  const same = has.get(me.mark) ?? [];
  if (same.length === 1 && alike.length === 1) return same[0]!.src;

  const above = change.above.get(me);
  const next = change.below.get(me);
  const below = next?.by;
  if (!same.length) {
    // Its own code changed, or what follows it: an edit above would have left the mark as it was. Or it is gone, or out of view.
    const at = (place: string) => placesIn(now, split(place).file).bySrc.get(place) ?? [];
    const another = (place: string) => at(place).some((p) => p.rev !== me.rev && had.has(p.mark));
    if (above === undefined) {
      if (another(src)) return null;
      // Nothing above it is known: what is below it says whether it was changed in place.
      if (below === 0) return src;
      return below === undefined || after.length === placesIn(was, split(src).file).places.length ? undefined : null;
    }
    return another(by(above)) ? null : by(above);
  }
  // Several that start alike: what is in it moved with it, else what moved around it tells which one it is.
  const fits = (lines: number) => same.some((p) => p.src === by(lines));
  if (below !== undefined && fits(below) && (below === (above ?? 0) || within(was, next!.place.node, src))) return by(below);
  if (above !== undefined && below !== undefined) return fits(above) === fits(below) ? null : by(fits(above) ? above : below);
  return same.length === alike.length ? same[alike.indexOf(me)]!.src : null;
}

const likes = new WeakMap<BoxTree, Map<string, Map<string, BoxNode[]>>>();

/** The elements written at `src`, by where the components they are in are used: those are told apart only by their order. */
function likeIn(tree: BoxTree, src: string): Map<string, BoxNode[]> {
  let its = likes.get(tree);
  if (!its) {
    likes.set(tree, (its = new Map()));
    for (const n of tree.nodes) {
      let by = its.get(n.box.src);
      if (!by) its.set(n.box.src, (by = new Map()));
      into(by, sitesOf(tree, n).join("\n"), n);
    }
  }
  return its.get(src) ?? new Map();
}

/** Where `n` of `was` is in `now`, by its index: null when it is gone or nothing tells, undefined when the pages don't say. */
export function whereNow(was: BoxTree, now: BoxTree, n: BoxNode, written?: Written): number | null | undefined {
  const src = placeAfter(was, now, n.box.src, written);
  if (src === undefined || src === null) return src;
  // The elements of a component are all written at one place: where it is used tells them apart.
  const chain = sitesOf(was, n);
  const sites = chain.map((s) => placeAfter(was, now, s, written) ?? (textChanged(was, now, s) ? null : s));
  if (sites.includes(null)) return null;
  const nth = likeIn(was, n.box.src).get(chain.join("\n"))!.indexOf(n);
  const to = likeIn(now, src).get(sites.join("\n"))?.[nth];
  if (to) return to.i;
  return src !== n.box.src || sites.some((s, i) => s !== chain[i]) ? null : undefined;
}
