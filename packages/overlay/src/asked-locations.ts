/**
 * Locations the UI asked this page to prove without selecting anything (`inspa:select-src` with `keep`): a request
 * about the designer's selection also names the places around it (where its component is used), and proving those must
 * not take the selection away from what the designer picked.
 *
 * Each is answered with `inspa:location-proof`, and again when the page runs another text of its file, for as long as
 * the same element is selected (the UI forgets them with the selection too). `./features/selection-proof.ts` looks.
 *
 * The later proofs are only ever of the element that was asked about. An edit that moves lines can put another element
 * at its location, and the UI sends a refused write again on such a proof: when the page can't tell that it is the same
 * element, it says nothing and the write stays refused.
 */
import { COMPONENT_ATTRIBUTE, SRC_ATTRIBUTE, USAGE_ATTRIBUTE } from "./constants.js";
import type { OverlayContext } from "./context.js";
import { locationProof, parseSrc, textSnippet } from "./element.js";
import { PROTOCOL_VERSION } from "./protocol.js";
import { type Fingerprint, fingerprint, sameFingerprint, stampedElements } from "./selection-key.js";

/** What the element at an asked location was when it was asked about. */
interface Identity {
  /** The stamp that names the location: where its component is used, or where the element itself is written. */
  stamp: typeof USAGE_ATTRIBUTE | typeof SRC_ATTRIBUTE;
  component: string;
  tag: string;
  fp: Fingerprint;
  /** All the text in it: the uses of one component often have the same fingerprint, and differ only in this. */
  text: string;
  /** How many places in the file have an element of its kind. Another number: one was added or removed, and lines moved. */
  places: number;
  /** How many of the other places have the same text. */
  alike: number;
}

interface Asked {
  el: Element;
  is: Identity;
  /** What was selected when it was asked. */
  selected: Element | null;
  /** The token last posted. */
  token: string | undefined;
}

/**
 * Most locations kept for one page; the ones asked longest ago go first. A frame where nothing is ever selected (another
 * design on the canvas) has no change of selection that would clear them.
 */
export const MAX_ASKED = 100;

const askedOf = new WeakMap<Document, Map<string, Asked>>();

const componentOf = (el: Element): string => el.getAttribute(COMPONENT_ATTRIBUTE) ?? "";
const textOf = (el: Element): string => textSnippet(el, Infinity);

/** The places in the file of `src` with an element of this kind, and how many besides `src` itself have `text` in one. */
function placesOf(doc: Document, src: string, { stamp, component, tag }: Pick<Identity, "stamp" | "component" | "tag">, text: string) {
  const file = parseSrc(src)?.file;
  const places = new Set<string>();
  const alike = new Set<string>();
  for (const el of stampedElements(doc)) {
    const at = el.getAttribute(stamp);
    if (!at || el.tagName.toLowerCase() !== tag || componentOf(el) !== component || parseSrc(at)?.file !== file) continue;
    places.add(at);
    if (at !== src && textOf(el) === text) alike.add(at);
  }
  return { places: places.size, alike: alike.size };
}

function identityOf(doc: Document, src: string, el: Element, stamp: Identity["stamp"]): Identity {
  const kind = { stamp, component: componentOf(el), tag: el.tagName.toLowerCase() };
  const text = textOf(el);
  return { ...kind, fp: fingerprint(el), text, ...placesOf(doc, src, kind, text) };
}

/** The element that was asked about, where it is still at `src`: the same node, or the one a hot update drew for it. */
function stillThere(doc: Document, src: string, { el: was, is }: Asked): Element | null {
  const same = (el: Element): boolean =>
    el.getAttribute(is.stamp) === src && el.tagName.toLowerCase() === is.tag && componentOf(el) === is.component && sameFingerprint(el, is.fp);
  // React reuses nodes by position: one that is still connected can be another element by now.
  const el = was.isConnected && same(was) ? was : stampedElements(doc).find(same);
  if (!el) return null;
  const now = placesOf(doc, src, is, is.text);
  if (now.places !== is.places) return null;
  // Its text is now at another place: the two changed places.
  if (now.alike > is.alike && textOf(el) !== is.text) return null;
  return el;
}

/** Posts the token of `src` when it is not the one last posted. One that can't be made yet is posted by a later look. */
function prove(ctx: OverlayContext, src: string, asked: Asked): void {
  const token = locationProof(asked.el).tokens[src];
  if (!token || token === asked.token) return;
  asked.token = token;
  ctx.post({ type: "inspa:location-proof", version: PROTOCOL_VERSION, src, tokens: { [src]: token } });
}

/** Proves `src`, written or used at `el`, and keeps the proof true of the text the page runs. */
export function askLocation(ctx: OverlayContext, src: string, el: Element): void {
  const stamp = [USAGE_ATTRIBUTE, SRC_ATTRIBUTE].find((name) => el.getAttribute(name) === src) as Identity["stamp"] | undefined;
  if (!stamp) return; // a line without its column: no token names it
  let all = askedOf.get(ctx.doc);
  if (!all) askedOf.set(ctx.doc, (all = new Map()));
  const asked: Asked = { el, is: identityOf(ctx.doc, src, el, stamp), selected: ctx.selected, token: undefined };
  all.delete(src);
  all.set(src, asked);
  if (all.size > MAX_ASKED) all.delete(all.keys().next().value!);
  prove(ctx, src, asked);
}

/** Looks at every asked location again. */
export function checkAsked(ctx: OverlayContext): void {
  const all = askedOf.get(ctx.doc);
  if (!all) return;
  for (const [src, asked] of all) {
    if (asked.selected !== ctx.selected) {
      all.delete(src);
      continue;
    }
    // Nothing new to say, which is most looks: no need to find out whether it is still the same element.
    if (asked.token && asked.el.isConnected && locationProof(asked.el).tokens[src] === asked.token) continue;
    // In the middle of a hot update it is not there, and a later look finds it.
    const el = stillThere(ctx.doc, src, asked);
    if (!el) continue;
    asked.el = el;
    prove(ctx, src, asked);
  }
}
