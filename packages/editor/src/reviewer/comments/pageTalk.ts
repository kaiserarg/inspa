/**
 * Asks a page of the design, which runs in a frame on an address of its own, what is at a point and where the parts
 * with a pin are. Inspa's own script in that page answers (cli, reviewer/page-script.ts). The design's code can answer
 * in its place, so:
 *
 * - only the frame that was asked is heard, on the design's address;
 * - an answer is held to its schema, and is a box to draw or words to show, never HTML and never a reason to do anything:
 *   a comment starts with the person's press on this page, not with a message;
 * - the page is told places in itself, and nothing of what people wrote.
 */
import { type PagePart, PagePartSchema } from "@inspa/protocol";

const NAME = "inspa-review";
const ANSWER_MS = 800;
/** Nothing is larger than this on a page a person looks at. */
const FAR = 1_000_000;

/** In the page's own pixels, from the corner of its window. */
export interface PageBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Found {
  /** The address in the app. */
  at: string;
  part: PagePart;
  box: PageBox;
}
/** Where the parts are now; null: it isn't on the page. */
export interface Seen {
  at: string;
  spots: Readonly<Record<string, PageBox | null>>;
}

const num = (v: unknown) => (typeof v === "number" && Math.abs(v) < FAR ? v : Number.NaN);

export function parseBox(value: unknown): PageBox | null {
  if (!Array.isArray(value)) return null;
  const [x, y, w, h] = value.slice(0, 4).map(num) as [number, number, number, number];
  return x + y + w + h === x + y + w + h && w >= 0 && h >= 0 ? { x, y, w, h } : null;
}
const parseAt = (v: unknown) => (typeof v === "string" && v ? v.slice(0, 500) : "/");

export function parseFound(m: Record<string, unknown>): Found | null {
  const part = PagePartSchema.safeParse(m.part);
  const box = parseBox(m.box);
  return part.success && box ? { at: parseAt(m.at), part: part.data, box } : null;
}

export function parseSeen(m: Record<string, unknown>, keys: readonly string[]): Seen | null {
  const spots = m.spots as Record<string, unknown> | null | undefined;
  if (!spots || typeof spots !== "object") return null;
  return { at: parseAt(m.at), spots: Object.fromEntries(keys.map((k) => [k, Object.hasOwn(spots, k) ? parseBox(spots[k]) : null])) };
}

type Tracked = readonly { key: string; part: PagePart }[];

export interface PageTalk {
  /** The part at this point; null when the page doesn't say. */
  at(x: number, y: number): Promise<Found | null>;
  /** From now on `onSeen` hears where the page is and where these are. Null: of nothing. */
  track(parts: Tracked | null): void;
  scroll(x: number, y: number, dx: number, dy: number): void;
  show(key: string): void;
  close(): void;
}

/** `onHome` hears once at which address the page opened. */
export function talkTo(
  frame: HTMLIFrameElement,
  { onHome, onSeen }: { onHome: (at: string) => void; onSeen: (seen: Seen) => void },
  win: Window = window,
): PageTalk {
  const origin = new URL(frame.src).origin;
  const waiting = new Map<number, (m: Record<string, unknown> | null) => void>();
  let parts: Tracked | null = null;
  let opened = false;
  let count = 0;
  const say = (m: object) => frame.contentWindow?.postMessage({ to: NAME, ...m }, origin);
  const track = () => say({ ask: "track", parts });
  const hear = (e: MessageEvent) => {
    const m = e.data as Record<string, unknown> | null;
    if (e.source !== frame.contentWindow || e.origin !== origin || !m || typeof m !== "object" || m.from !== NAME) return;
    // A page that was loaded anew, also by a link in it.
    if (m.ready) {
      if (!opened) onHome(parseAt(m.at));
      opened = true;
      if (parts) track();
    } else if (typeof m.n === "number") waiting.get(m.n)?.(m);
    else if (parts) {
      const seen = parseSeen(
        m,
        parts.map((p) => p.key),
      );
      if (seen) onSeen(seen);
    }
  };
  win.addEventListener("message", hear);
  return {
    async at(x, y) {
      const n = ++count;
      const m = await new Promise<Record<string, unknown> | null>((ok) => {
        waiting.set(n, ok);
        setTimeout(() => ok(null), ANSWER_MS);
        say({ ask: "at", n, x, y });
      });
      waiting.delete(n);
      return m && parseFound(m);
    },
    track(next) {
      const before = parts;
      parts = next;
      if (next || before) track();
    },
    scroll: (x, y, dx, dy) => say({ ask: "scroll", x, y, dx, dy }),
    show: (key) => say({ ask: "show", key }),
    close: () => win.removeEventListener("message", hear),
  };
}
