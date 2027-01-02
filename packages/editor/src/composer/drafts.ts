/**
 * The message that isn't sent yet, kept for each chat until it is sent or taken out by hand: the words, the @ picks,
 * the skill, the quoted comments, the pictures and files. The keeper holds them while this page lives (the Chat panel
 * comes and goes) and hands each change to the host, which keeps it across reloads and restarts.
 */
import type { CommentsAsked } from "../share/askComments.js";
import type { Mention } from "./mentions.js";
import type { PromptTarget } from "./Composer.js";
import type { Attachment, ComposerState, ComposerStore } from "./store.js";

export type KeptAttachment = Omit<Attachment, "src">;

export interface KeptDraft {
  text: string;
  mentions: Mention[];
  skill: string | null;
  comments: CommentsAsked | null;
  /** The part of the design asked about from elsewhere (History, a suggestion). */
  target: PromptTarget | null;
  targetCleared: boolean;
  attachments: KeptAttachment[];
}

export interface DraftsHost {
  /** Every chat's draft, by its key. */
  read(): Promise<Record<string, KeptDraft>>;
  /** Null takes it out. An attachment without `data` keeps what was sent before. `leaving`: the page is going. */
  write(key: string, draft: KeptDraft | null, leaving?: boolean): Promise<void>;
}

export interface DraftKeeper {
  /** Resolves once what was kept is here. */
  ready: Promise<void>;
  loaded(): boolean;
  get(key: string): KeptDraft | undefined;
  set(key: string, draft: KeptDraft | null): void;
  /** Writes what is waiting. Resolves once it is written, or couldn't be. */
  flush(leaving?: boolean): Promise<void>;
}

/** Typing is written once it pauses. */
const WRITE_MS = 300;
/** What a box says about an attachment that didn't come back. */
export const NOT_KEPT = "Not kept: attach it again.";

const hasContent = (d: KeptDraft) => !!(d.text || d.mentions.length || d.skill || d.comments || d.attachments.length);

export function createDraftKeeper(host: DraftsHost, wait = WRITE_MS): DraftKeeper {
  const drafts = new Map<string, KeptDraft>();
  /** Changed here before the kept ones arrived: what is here wins. */
  const changed = new Set<string>();
  const waiting = new Set<string>();
  /** Attachments whose data the host has: not sent again with every word. */
  const held = new Set<string>();
  const heldKey = (key: string, id: string) => `${key}\n${id}`;
  let loaded = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = Promise.resolve();

  const ready = host
    .read()
    .then((all) => {
      for (const [key, draft] of Object.entries(all)) {
        if (changed.has(key)) continue;
        drafts.set(key, draft);
        for (const a of draft.attachments) if (a.data) held.add(heldKey(key, a.id));
      }
    })
    .catch(() => {})
    .then(() => void (loaded = true));

  const write = async (key: string, leaving: boolean) => {
    const draft = drafts.get(key) ?? null;
    const sent: string[] = [];
    const body = draft && {
      ...draft,
      attachments: draft.attachments.map((a) => {
        if (!a.data) return a;
        if (held.has(heldKey(key, a.id))) {
          const { data: _, ...rest } = a;
          return rest;
        }
        sent.push(heldKey(key, a.id));
        return a;
      }),
    };
    try {
      await host.write(key, body, leaving);
      if (!draft) for (const k of [...held]) if (k.startsWith(`${key}\n`)) held.delete(k);
      for (const k of sent) held.add(k);
    } catch {
      // Tried again with the next change, or when the page goes.
      waiting.add(key);
    }
  };

  const flush = (leaving = false): Promise<void> => {
    clearTimeout(timer);
    const keys = [...waiting];
    waiting.clear();
    // A page that is going can't wait its turn.
    if (leaving) return Promise.all(keys.map((k) => write(k, true))).then(() => {});
    for (const key of keys) last = last.then(() => write(key, false));
    return last;
  };

  return {
    ready,
    loaded: () => loaded,
    get: (key) => drafts.get(key),
    set(key, draft) {
      const kept = draft && hasContent(draft) ? draft : null;
      const before = drafts.get(key);
      if (!kept && !before && loaded) return;
      if (kept) drafts.set(key, kept);
      else drafts.delete(key);
      changed.add(key);
      waiting.add(key);
      clearTimeout(timer);
      // Gone, or another picture: written at once, so that a sent message never comes back.
      const urgent = !kept || kept.attachments.length !== (before?.attachments.length ?? 0);
      if (urgent) void flush();
      else timer = setTimeout(() => void flush(), wait);
    },
    flush,
  };
}

/** What the box holds, as it is kept. In Go to mode the words are the ones put aside. */
export function draftOf(s: ComposerState): KeptDraft {
  return {
    text: s.goTo ? s.stash : s.text,
    mentions: s.mentions,
    skill: s.skill,
    comments: s.comments,
    target: s.target,
    targetCleared: s.targetCleared,
    attachments: s.attachments.map(({ src: _, ...a }) => a),
  };
}

/** A kept attachment in the box again. One that was still being read or saved is named, to attach again. */
function restored(a: KeptAttachment): Attachment {
  if (a.status === "failed") return a;
  if (a.status !== "attached" || a.saving || (!a.data && !a.figma)) {
    const { data: _, saving: __, ...rest } = a;
    return { ...rest, status: "failed", error: NOT_KEPT };
  }
  return a.data && a.mediaType ? { ...a, src: `data:${a.mediaType};base64,${a.data}` } : a;
}

const EMPTY: KeptDraft = { text: "", mentions: [], skill: null, comments: null, target: null, targetCleared: false, attachments: [] };

export interface BoxDrafts {
  /** The box is now the chat `key`'s. `carry`: it is the same chat under a new name, so what is in the box stays. */
  show(key: string, carry: boolean): void;
  /** The box is now a new chat's that can't be named yet: what is typed from here on goes with the next `show`. */
  unnamed(): void;
  stop(): void;
}

/** Keeps `store` in step with its chat's draft in `keeper`. */
export function keepBox(store: ComposerStore, keeper: DraftKeeper): BoxDrafts {
  let key: string | null = null;
  /** The chat whose draft isn't here yet. */
  let next: string | null = null;
  let applying = false;
  let stopped = false;

  const apply = (d: KeptDraft) => {
    applying = true;
    store.setState({ ...d, attachments: d.attachments.map(restored), goTo: false, stash: "", active: -1 });
    applying = false;
  };
  /** What was typed or attached before the kept draft came joins it. */
  const join = (kept: KeptDraft, now: KeptDraft): KeptDraft => ({
    ...kept,
    text: [kept.text, now.text].filter(Boolean).join("\n"),
    mentions: [...kept.mentions, ...now.mentions.filter((m) => !kept.mentions.some((k) => k.kind === m.kind && k.id === m.id))],
    skill: now.skill ?? kept.skill,
    comments: now.comments ?? kept.comments,
    target: now.target ?? kept.target,
    attachments: [...kept.attachments, ...now.attachments],
  });

  const open = (to: string) => {
    key = to;
    next = null;
    const now = draftOf(store.getState());
    const kept = keeper.get(to);
    if (kept) apply(hasContent(now) ? join(kept, now) : kept);
    keeper.set(to, draftOf(store.getState()));
  };

  const off = store.subscribe((s, prev) => {
    if (applying || !key) return;
    const same =
      s.text === prev.text &&
      s.stash === prev.stash &&
      s.mentions === prev.mentions &&
      s.skill === prev.skill &&
      s.comments === prev.comments &&
      s.target === prev.target &&
      s.targetCleared === prev.targetCleared &&
      s.attachments === prev.attachments;
    if (!same) keeper.set(key, draftOf(s));
  });

  return {
    show(to, carry) {
      if (to === key || to === next) return;
      if (key === null) {
        next = to;
        if (keeper.loaded()) return open(to);
        return void keeper.ready.then(() => {
          if (!stopped && next) open(next);
        });
      }
      if (carry) {
        keeper.set(key, null);
        return open(to);
      }
      key = to;
      apply(keeper.get(to) ?? EMPTY);
    },
    unnamed() {
      next = null;
      if (key === null) return;
      key = null;
      apply(EMPTY);
    },
    stop() {
      stopped = true;
      off();
    },
  };
}
