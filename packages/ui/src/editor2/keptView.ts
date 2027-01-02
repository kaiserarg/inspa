/**
 * How the canvas was left, across starts. The editor keeps it in localStorage, which belongs to one port, and every
 * start has another: so it is read back from the server before the editor loads, and sent there as it changes.
 */
import { APP_THEME_KEY } from "./projectState.js";

/** What is kept for each project. */
const PROJECT_KEYS = [
  "inspa.editor.frameBoxes",
  "inspa.editor.spread",
  "inspa.editor.spread.axes",
  APP_THEME_KEY,
  "inspa:last-selection",
  "inspa.share.seen",
  "inspa.editor.libraryOk",
];
/** Per project too, with a design's or a project's name after them. */
const PROJECT_PREFIXES = ["inspa.editor.camera:", "inspa.chat."];
/** What is the person's, whatever the project. */
const PERSON_KEYS = ["inspa.editor.welcomed", "inspa.editor.hints", "inspa.editor.leftWidth", "inspa:show-comments"];

const ID_KEY = "inspa.editor.projectId";
const OWNER_KEY = "inspa.editor.owner";
const REV_KEY = { project: "inspa.editor.rev.project", person: "inspa.editor.rev.person" } as const;
const SEND_MS = 500;
const WAIT_MS = 3000;
/** A browser sends no bigger body while its page goes. */
const LEAVING_MAX = 60_000;

type Scope = keyof typeof REV_KEY;
type Values = Record<string, string>;
interface Kept {
  rev: string;
  values: Values;
}
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

const belongs: Record<Scope, (key: string) => boolean> = {
  project: (k) => PROJECT_KEYS.includes(k) || PROJECT_PREFIXES.some((p) => k.startsWith(p)),
  person: (k) => PERSON_KEYS.includes(k),
};

function held(storage: Store, scope: Scope): Values {
  const out: Values = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    const value = key && belongs[scope](key) ? storage.getItem(key) : null;
    if (key && value !== null) out[key] = value;
  }
  return out;
}

const drop = (storage: Store, scope: Scope) => {
  for (const key of Object.keys(held(storage, scope))) storage.removeItem(key);
};

/**
 * Puts the server's copy in place. This page's own stays when the server's hasn't changed since it was sent there, as
 * after a reload that beat the last save.
 */
function take(storage: Store, scope: Scope, kept: Kept): void {
  if (storage.getItem(REV_KEY[scope]) === kept.rev) return;
  drop(storage, scope);
  for (const [key, value] of Object.entries(kept.values)) if (belongs[scope](key)) storage.setItem(key, value);
  storage.setItem(REV_KEY[scope], kept.rev);
}

export interface KeptViewOptions {
  fetch?: typeof fetch;
  storage?: Store;
  page?: Pick<Window, "addEventListener" | "removeEventListener">;
}

/** Reads the view back and keeps sending its changes. Never throws; returns what stops it. */
export async function keepView(opts: KeptViewOptions = {}): Promise<() => void> {
  const ask = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const none = () => {};
  /** What the server holds, as far as this page knows; undefined: nothing yet, so the first send makes it. */
  const sent: Partial<Record<Scope, Values>> = {};
  let storage: Store;
  let id: string;
  try {
    storage = opts.storage ?? localStorage;
    const res = await ask("/api/view-state", { signal: AbortSignal.timeout(WAIT_MS) });
    if (!res.ok) return none;
    const got = (await res.json()) as { id?: string; name?: string; project: Kept | null; person: Kept | null };
    if (!got.id) return none;
    id = got.id;
    // Values from before the server kept them are taken over once, unless this address was another project's.
    const was = storage.getItem(ID_KEY);
    const owner = storage.getItem(OWNER_KEY);
    const foreign = was !== null ? was !== id : owner !== null && owner !== got.name;
    if (foreign) {
      drop(storage, "project");
      storage.removeItem(REV_KEY.project);
    }
    for (const scope of ["project", "person"] as const) {
      const kept = got[scope];
      if (!kept) continue;
      take(storage, scope, kept);
      sent[scope] = kept.values;
    }
    storage.setItem(ID_KEY, id);
    if (got.name) storage.setItem(OWNER_KEY, got.name);
  } catch {
    return none;
  }

  let sending = false;
  const send = async (leaving = false) => {
    if (sending && !leaving) return;
    const changes: Partial<Record<Scope, Record<string, string | null>>> = {};
    const now: Partial<Record<Scope, Values>> = {};
    try {
      // The address is another project's now: this page's values are no longer its own.
      if (storage.getItem(ID_KEY) !== id) return;
      for (const scope of ["project", "person"] as const) {
        const values = held(storage, scope);
        const before = sent[scope];
        const diff: Record<string, string | null> = {};
        for (const [k, v] of Object.entries(values)) if (before?.[k] !== v) diff[k] = v;
        for (const k of Object.keys(before ?? {})) if (!(k in values)) diff[k] = null;
        if (before && !Object.keys(diff).length) continue;
        changes[scope] = diff;
        now[scope] = values;
      }
      if (!Object.keys(changes).length) return;
      sending = true;
      const body = JSON.stringify({ id, ...changes });
      const res = await ask("/api/view-state", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        keepalive: leaving && body.length < LEAVING_MAX,
      });
      if (!res.ok) return;
      const saved = (await res.json()) as Partial<Record<Scope, { was: string | null; rev: string }>>;
      for (const scope of ["project", "person"] as const) {
        const s = saved[scope];
        if (!s) continue;
        sent[scope] = now[scope];
        // Only when no other window saved in between: else the next load takes the server's.
        if (s.was === null || s.was === storage.getItem(REV_KEY[scope])) storage.setItem(REV_KEY[scope], s.rev);
      }
    } catch {
      // Tried again at the next turn.
    } finally {
      sending = false;
    }
  };
  await send();
  const timer = setInterval(() => void send(), SEND_MS);
  const leave = () => void send(true);
  const page = opts.page ?? window;
  page.addEventListener("pagehide", leave);
  return () => {
    clearInterval(timer);
    page.removeEventListener("pagehide", leave);
  };
}
