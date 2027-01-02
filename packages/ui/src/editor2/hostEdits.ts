/**
 * Direct edits, host side (E06 Overlay; classic useTextEditing.ts, useStructureEdits.tsx): in-place text, duplicate,
 * delete and reorder over the daemon's no-agent routes (`/api/text`, `/api/structure`, `/api/move`). Each takes the
 * frame's route so the daemon knows which page the designer is on, and resolves with the step's description.
 */
import {
  askReach,
  isShared,
  leaveForChat,
  missesData,
  type DocStore,
  type ElementClip,
  type NoticeOffer,
  type OverlayCommands,
  partName,
  type PartUse,
  type PasteHints,
  sampleData,
  setSampleData,
} from "@inspa/editor";
import { useMemo } from "react";
import { ApiError, type InspaApi } from "../api.js";
import { holdPlaces } from "../api/source-rev.js";
import type { TextInfo } from "../api/text.js";
import { fillSampleData } from "./dataCommands.js";
import { handEdit, inTurn } from "./hostInspector.js";
import { createHostSelection } from "./hostSelection.js";
import { hereNote } from "./hostRuns.js";

/**
 * OV-9's words for text that can't be typed in place. Text the daemon can't trace to one literal (`untraced`: it is
 * rendered from an expression over the app's data, `{formatAmount(inv.amountCents)}`) "comes from data" (E06).
 */
export function textRefusal(info: { reason?: string | undefined; message: string; expr?: string }): string {
  if (fromData(info)) return "This text comes from your app's data. Ask in the chat to change it.";
  return TEXT_WORDS[info.reason ?? ""] ?? info.message;
}

const LOST = "The page has changed. Reload it and try again.";
const ASK = "Couldn't find this text in your code. Ask in the chat to change it.";
const TEXT_WORDS: Readonly<Record<string, string>> = {
  empty: "There's no text here to change.",
  mixed: "This has several parts. Click the one you want, or ask in the chat.",
  expression: ASK,
  ambiguous: ASK,
  untraced: ASK,
  "not-found": LOST,
  stale: LOST,
  busy: "Another change is still being saved. Try again in a moment.",
};

/** A translation call (`t("delete")`, `i18n.t(...)`, `formatMessage(...)`) is locale text, not data. */
const LOCALE_CALL = /^(?:[\w$]+\.)?(?:t|\$t|formatMessage|translate)\(/;

/** Untraced text rendered from an expression that isn't a translation: it comes from the app's data. */
export function fromData(info: { reason?: string | undefined; expr?: string }): boolean {
  return info.reason === "untraced" && !(info.expr && LOCALE_CALL.test(info.expr.trim()));
}

/**
 * OV-9: text that comes from data offers the data. Sample data can be changed; a page that is missing its data can be
 * filled. A page with its own data offers nothing: filling it would hide what is real.
 */
export function fixtureOffer(frameId: string, root: ParentNode): NoticeOffer | null {
  const { on, pages } = sampleData();
  const page = pages[frameId];
  if (on && page?.used.length)
    return {
      label: "Change sample data",
      run: async () => {
        setSampleData({ editing: page.used });
        return "Change it in the list";
      },
    };
  if (!missesData(page)) return null;
  return {
    label: "Fill with sample data",
    run: async () => {
      await fillSampleData(root);
      return "This app now shows sample data";
    },
  };
}

/** OV-9 (#1005): translated text edits its string in the locale file; the notice names it ("src/locales/en.json · invoices.title"). */
export function localeWhere(info: TextInfo): string | null {
  if (!info.editable || info.kind !== "locale" || !info.file) return null;
  return info.via ? `${info.file} · ${info.via}` : info.file;
}

/** They picked something else while the question waited: nothing was changed, and nothing went wrong. */
const NOT_ANSWERED = "Nothing changed.";

/** A delete made before this one was written has put another element where the picked one was. */
const MOVED = "The page has just changed. Click the element again.";

/**
 * Before a hand edit writes at `src`: the part of the app that line belongs to, and whether to change it everywhere, when
 * other places show it too. Null: only this place shows it, so it is just written.
 */
export async function reachOf(api: Pick<InspaApi, "partAt">, src: string): Promise<{ part: PartUse; to: "here" | "all" } | null> {
  const part = await api.partAt?.(src).catch(() => null);
  if (!part || !isShared(part)) return null;
  const to = await askReach(part);
  if (!to) throw new Error(NOT_ANSWERED);
  return { part, to };
}

/**
 * The Design tab's writes and the handles on the page. Nothing is asked: the panel's Component or Instance says how far
 * each reaches (editor `appliesTo`).
 */
export const styleWriter =
  <T>(write: (req: T) => Promise<boolean>) =>
  (req: T): Promise<boolean> =>
    handEdit(() => write(req));

/** Another hand edit for one place of a shared part: no plain write can do that, so it waits for the chat. Null: nothing was written. */
export function editHere(part: PartUse, src: string, title: string, what: string, route: string | undefined): null {
  leaveForChat({ title, ask: `${hereNote([part])}\n${what}`, src, ...(route ? { route } : {}) });
  return null;
}

export function useHostEdits<T extends OverlayCommands>(api: InspaApi, doc: DocStore, base: T): T {
  return useMemo(() => withEdits(api, doc, base), [api, doc, base]);
}

export function withEdits<T extends OverlayCommands>(api: InspaApi, doc: DocStore, base: T): T {
  const route = (frameId: string) => {
    const r = doc.getState().frames.find((f) => f.id === frameId)?.route;
    return r ? { route: r } : {};
  };
  const out: OverlayCommands = {};
  if (api.readText && api.editText) {
    out.readText = async (frameId, src, usage, text) => {
      const info = await api.readText!(src, usage, text);
      if (info.editable) {
        const where = localeWhere(info);
        return { editable: true, ...(info.at ? { at: info.at } : {}), ...(where ? { where } : {}) };
      }
      const offer = fromData(info) ? fixtureOffer(frameId, document) : null;
      return { editable: false, message: textRefusal(info), ...(offer ? { offer } : {}) };
    };
    out.editText = async (frameId, req) => {
      const asked = await reachOf(api, req.at ?? req.src);
      if (asked?.to === "here")
        return editHere(
          asked.part,
          req.src,
          `${partName(asked.part.name)} · Text · ${req.before} → ${req.text}`,
          `Change the text ${JSON.stringify(req.before)} at ${req.at ?? req.src} to ${JSON.stringify(req.text)}.`,
          route(frameId).route,
        );
      return (
        await inTurn(() =>
          api.editText!({
            src: req.src,
            ...(req.usage ? { usage: req.usage } : {}),
            text: req.text,
            expect: req.before,
            ...(req.at ? { at: req.at } : {}),
            ...route(frameId),
          }),
        ).catch((e: unknown) => {
          throw e instanceof ApiError ? new Error(textRefusal(e)) : e;
        })
      ).message;
    };
  }
  if (api.structureEdit)
    out.structure = async (frameId, op, srcs) => {
      const places = holdPlaces(srcs);
      try {
        return await structureAt(frameId, op, srcs, places.same);
      } finally {
        places.done();
      }
    };
  const structureAt = async (frameId: string, op: "duplicate" | "delete", srcs: readonly string[], same: () => boolean): Promise<string | null> => {
    const asked = srcs[0] ? await reachOf(api, srcs[0]) : null;
    if (asked?.to === "here")
      return editHere(
        asked.part,
        srcs[0]!,
        `${partName(asked.part.name)} · ${op === "delete" ? "Removed part of it" : "Copied part of it"}`,
        `${op === "delete" ? "Remove" : "Duplicate"} the elements at ${srcs.join(", ")}.`,
        route(frameId).route,
      );
    const write = async () => {
      if (!same()) throw new Error(MOVED);
      return api.structureEdit!({ op, srcs: [...srcs], ...route(frameId) });
    };
    return (await inTurn(write)).message;
  };
  if (api.copyElements) out.copy = (_frameId, srcs, drawn, cut) => api.copyElements!({ srcs: [...srcs], drawn: [...drawn], ...(cut ? { cut } : {}) });
  if (api.pasteElements) {
    /** What was pasted last into a part they said to change everywhere: the next paste beside it isn't asked about again. */
    let everywhere: readonly string[] = [];
    const pasteAt = async (frameId: string, target: string, clip: ElementClip, hints: PasteHints, same: () => boolean) => {
      const asked = everywhere.includes(target) ? null : await reachOf(api, target);
      if (asked?.to === "here")
        throw new Error(`${partName(asked.part.name)} is drawn from one place in the code, so what is pasted in it shows everywhere it is used.`);
      const write = async () => {
        if (!same()) throw new Error(MOVED);
        return api.pasteElements!({ target, clip, hints, ...route(frameId) });
      };
      const { message, srcs } = await inTurn(write);
      everywhere = asked || everywhere.includes(target) ? srcs : [];
      return { message, srcs };
    };
    out.paste = async (frameId, target, clip, hints) => {
      const places = holdPlaces([target]);
      try {
        return await pasteAt(frameId, target, clip, await hints, places.same);
      } finally {
        places.done();
      }
    };
  }
  if (api.moveElement)
    out.reorder = async (frameId, src, target, where) => {
      const asked = await reachOf(api, src);
      if (asked?.to === "here")
        return editHere(
          asked.part,
          src,
          `${partName(asked.part.name)} · Moved a part of it`,
          `Move the element at ${src} ${where} the one at ${target}.`,
          route(frameId).route,
        );
      return (await inTurn(() => api.moveElement!({ src, target, where, ...route(frameId) }))).message;
    };
  const { editText, structure, paste, reorder } = out;
  if (editText) out.editText = (...a) => handEdit(() => editText(...a));
  if (structure) out.structure = (...a) => handEdit(() => structure(...a));
  if (paste) out.paste = (...a) => handEdit(() => paste(...a));
  if (reorder) out.reorder = (...a) => handEdit(() => reorder(...a));
  return { ...base, ...createHostSelection(doc), ...out };
}
