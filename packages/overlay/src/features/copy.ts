/**
 * Copy and paste: the editor asks how an element was drawn (`inspa:get-drawn`), and the overlay answers with the values
 * its JSX had (`inspa:drawn`), read from React. The code of a list's row says `{item.name}`, which means nothing
 * anywhere else; a copy of the row that was picked needs the name it shows.
 */
import { SRC_ATTRIBUTE, USAGE_ATTRIBUTE } from "../constants.js";
import { visibleStamped } from "../boxes.js";
import type { OverlayContext } from "../context.js";
import { fiberName } from "../element.js";
import type { OverlayFeature } from "../features.js";
import { type BoxRef, type DrawnAs, type DrawnElement, PROTOCOL_VERSION } from "../protocol.js";

/** Elements whose props are read in one answer, and the longest string or list taken. */
const MAX_NODES = 600;
const MAX_TEXT = 4000;
const MAX_LIST = 60;

const LEAF = /^(a|button|input|select|textarea|option|label|img|video|audio|canvas|iframe|svg|p|h[1-6]|hr|br)$/;

/** What React's development build keeps of a Server Component, which has no fiber of its own. */
interface ServerInfo {
  name?: unknown;
  props?: unknown;
}
interface Fiber {
  type: unknown;
  _debugInfo?: readonly ServerInfo[] | null;
  _debugOwner?: ServerInfo | null;
  memoizedProps?: unknown;
  return: Fiber | null;
}

const NO = { $no: true };
const isElement = (v: object): v is { props?: unknown } => "$$typeof" in v && "props" in v;

/** A plain object or list as JSON, or undefined when something in it isn't. */
function plain(v: unknown, depth = 0): unknown {
  if (v === null || typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) return v;
  if (typeof v !== "object" || depth > 4) return undefined;
  if (Array.isArray(v)) {
    const list = v.map((x) => plain(x, depth + 1));
    return list.length > MAX_LIST || list.includes(undefined) ? undefined : list;
  }
  const proto: unknown = Object.getPrototypeOf(v);
  if ((proto !== null && Object.getPrototypeOf(proto as object) !== null) || "$$typeof" in v) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    const p = plain(x, depth + 1);
    if (p === undefined) return undefined;
    out[k] = p;
  }
  return out;
}

/** What {@link DrawnAs} holds of some props. `left` is how many more elements may be read. */
export function drawnProps(props: unknown, left = { n: MAX_NODES }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!props || typeof props !== "object" || left.n-- <= 0) return out;
  const value = (v: unknown): unknown => {
    if (v === undefined || v === null) return null;
    if (typeof v === "function") return { $fn: true };
    if (typeof v === "string") return v.length > MAX_TEXT ? NO : v;
    if (typeof v === "object" && isElement(v)) return left.n > 0 ? { $el: drawnProps(v.props, left) } : NO;
    return plain(v) ?? NO;
  };
  const child = (v: unknown): unknown => (Array.isArray(v) ? (v.length > MAX_LIST ? NO : v.map(child)) : value(v));
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("data-inspa-")) continue;
    if (k !== "children") out[k] = value(v);
    else out.children = Array.isArray(v) ? v.map(child) : v === undefined ? [] : [child(v)];
  }
  return out;
}

/** The element, then each component whose root it is. */
export function drawnAs(el: Element): DrawnAs[] {
  const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
  let fiber = key ? ((el as unknown as Record<string, Fiber | undefined>)[key] ?? null) : null;
  const out: DrawnAs[] = [];
  const server = (info: ServerInfo | null | undefined) => {
    if (typeof info?.name === "string" && info.props && !out.some((o) => o.name === info.name)) out.push({ name: info.name, props: drawnProps(info.props) });
  };
  for (let hops = 0; fiber && hops < 30 && out.length < 8; hops++, fiber = fiber.return) {
    const host = typeof fiber.type === "string";
    if (host && hops) break;
    const name = host ? (fiber.type as string) : fiberName(fiber.type);
    if (name) out.push({ name, props: drawnProps(fiber.memoizedProps) });
    // Listed outermost first.
    for (const info of [...(fiber._debugInfo ?? [])].reverse()) server(info);
    if (host) server(fiber._debugOwner);
  }
  return out;
}

const rows = (display: string) => /flex|grid/.test(display);

export function installCopy({ win, doc, post }: Pick<OverlayContext, "win" | "doc" | "post">): OverlayFeature {
  const find = (ref: BoxRef): Element | null => {
    let n = 0;
    for (const { el } of visibleStamped(doc)) {
      if (el.getAttribute(SRC_ATTRIBUTE) !== ref.src) continue;
      if (n++ === ref.nth) return ref.usage === undefined || el.getAttribute(USAGE_ATTRIBUTE) === ref.usage ? el : null;
    }
    return null;
  };
  const describe = (el: Element): DrawnElement => {
    const display = (e: Element | null) => (e ? win.getComputedStyle(e).display : "");
    const inline = (e: Element) => display(e).startsWith("inline") && !rows(display(e.parentElement));
    return {
      as: drawnAs(el),
      inline: inline(el),
      inlineInside: !!el.lastElementChild && inline(el.lastElementChild),
      leaf: LEAF.test(el.tagName.toLowerCase()),
    };
  };
  return {
    onMessage: {
      "inspa:get-drawn": (data, e) => {
        // The page's own words: to a real origin only, like its boxes.
        if (typeof e.origin !== "string" || !/^https?:\/\/[^/]+$/.test(e.origin)) return;
        const items = (Array.isArray(data.items) ? data.items : []).slice(0, 50).map((ref) => {
          const el = find(ref);
          return el && describe(el);
        });
        post({ type: "inspa:drawn", version: PROTOCOL_VERSION, requestId: String(data.requestId ?? ""), items }, e.origin);
      },
    },
  };
}
