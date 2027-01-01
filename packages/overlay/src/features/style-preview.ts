/**
 * Style inspector previews (#189): `inspa:style-preview` previews the inspector's pending changes
 * for one element with a temporary attribute and an injected `!important` rule (never the app's
 * inline style), and answers with a fresh `inspa:computed-style`. Design mode's
 * `inspa:discard-preview` drops them all (`dropAll`). The design check (#1376, ../check.ts)
 * borrows the same sheet to preview a mark's fix (`previewFix`).
 */
import { OVERLAY_ATTRIBUTE, PREVIEW_ATTRIBUTE, SRC_ATTRIBUTE, USAGE_ATTRIBUTE } from "../constants.js";
import { visibleStamped } from "../boxes.js";
import type { OverlayContext } from "../context.js";
import type { MessageHandlers } from "../features.js";
import { CHECK_FIX_PROPERTIES, type StyleChange } from "../protocol.js";
import { stampedElements } from "../selection-key.js";
import { previewCss } from "../styles.js";

interface Preview {
  id: string;
  src: string;
  usage: string | undefined;
  els: Element[];
  css: string;
}

export type StylePreviews = ReturnType<typeof installStylePreview>;

export function installStylePreview(ctx: OverlayContext) {
  const { doc, layer, schedule, postComputed, perfMark } = ctx;
  /** Style-inspector previews (#189), one for each element of a `src` or for one use of it. */
  let previews: Preview[] = [];
  let previewSeq = 0;
  let previewStyle: HTMLStyleElement | null = null;

  function renderPreviews() {
    const css = previews
      .map((p) => p.css)
      .filter(Boolean)
      .join("\n");
    if (!css) {
      previewStyle?.remove();
      previewStyle = null;
      return;
    }
    if (!previewStyle) {
      previewStyle = doc.createElement("style");
      previewStyle.setAttribute(OVERLAY_ATTRIBUTE, "preview");
      layer.appendChild(previewStyle);
    }
    previewStyle.textContent = css;
  }

  const isAt = (el: Element, src: string, usage?: string) => el.getAttribute(SRC_ATTRIBUTE) === src && (!usage || el.getAttribute(USAGE_ATTRIBUTE) === usage);

  /**
   * Drops what is previewed at `src`, and hands it back. With `usage`, the previews of its other uses stay. The edit itself
   * can add lines above the element: its preview was made for the old place, and its stamp says the new one.
   */
  function dropPreview(src: string, usage?: string): Preview[] {
    const gone = previews.filter((p) => (p.src === src && (!usage || !p.usage || p.usage === usage)) || p.els.some((el) => isAt(el, src, usage)));
    for (const p of gone) for (const el of p.els) if (el.getAttribute(PREVIEW_ATTRIBUTE) === p.id) el.removeAttribute(PREVIEW_ATTRIBUTE);
    previews = previews.filter((p) => !gone.includes(p));
    return gone;
  }

  function computedFor(src: string, usage?: string) {
    const selected = ctx.selected;
    const el = selected && isAt(selected, src, usage) ? selected : previews.find((p) => p.src === src && (!usage || p.usage === usage))?.els[0];
    if (el) postComputed(el);
    schedule(); // the box may have changed size
  }

  /** Preview the inspector's changes for `src` (one use of it with `usage`, one row with `nth`), replacing its previous preview (`[]` drops it). */
  function previewStyles(src: string, changes: readonly StyleChange[], { usage, nth, except }: { usage?: string; nth?: number; except?: number } = {}) {
    const selected = ctx.selected;
    dropPreview(src, usage);
    const row = (n: number) => [...visibleStamped(doc)].filter(({ el }) => el.getAttribute(SRC_ATTRIBUTE) === src)[n]?.el;
    const only = nth === undefined ? undefined : row(nth);
    const but = except === undefined ? undefined : row(except);
    const els = stampedElements(doc).filter((e) => isAt(e, src, usage) && (!only || e === only) && e !== but);
    if (selected && selected !== but && !only && selected.isConnected && isAt(selected, src, usage) && !els.includes(selected)) els.push(selected);
    const id = `p${++previewSeq}`;
    const css = previewCss(id, changes);
    if (els.length && css) {
      for (const el of els) el.setAttribute(PREVIEW_ATTRIBUTE, id);
      previews.push({ id, src, usage, els, css });
    }
    renderPreviews();
    perfMark("inspa:preview-applied"); // speed budget (#742): Inspector change → preview
    computedFor(src, usage);
  }

  function dropInspectorPreviews() {
    const srcs = [...new Set(previews.map((p) => p.src))];
    // #1783: the elements that showed a preview, whatever their stamp says now. A hot update can move
    // the previewed element (an agent saved a line above it): its stamp is no longer the `src` the preview
    // was made for, and a computed style asked for by that `src` would never be sent, so the Inspector
    // (and the next keyboard nudge) would go on from the dropped preview's value.
    const shown = new Set(previews.flatMap((p) => p.els));
    for (const src of srcs) dropPreview(src);
    renderPreviews();
    const selected = ctx.selected;
    const posted = new Set<Element>();
    for (const el of [...ctx.extras, ...(selected ? [selected] : [])]) {
      if (!shown.has(el) || !el.isConnected) continue;
      postComputed(el);
      posted.add(el);
    }
    for (const src of srcs) {
      const el = selected && selected.getAttribute(SRC_ATTRIBUTE) === src ? selected : undefined;
      if (!el || !posted.has(el)) computedFor(src);
    }
    schedule();
  }

  /** Design check (#1376): what the Inspector was previewing on the element whose fix is previewed now. */
  let checkPrior: { src: string; was: Preview[] } | null = null;
  /** Preview a design check mark's fix on these elements of `src`; `null` restores what the page showed before. */
  function previewFix(t: { src: string; els: Element[]; change: StyleChange } | null) {
    if (checkPrior) {
      dropPreview(checkPrior.src);
      for (const was of checkPrior.was) {
        for (const el of was.els) if (el.isConnected) el.setAttribute(PREVIEW_ATTRIBUTE, was.id);
        previews.push(was);
      }
      checkPrior = null;
    }
    if (t) {
      checkPrior = { src: t.src, was: dropPreview(t.src) };
      const id = `p${++previewSeq}`;
      const css = previewCss(id, [t.change], CHECK_FIX_PROPERTIES);
      if (css) {
        for (const el of t.els) el.setAttribute(PREVIEW_ATTRIBUTE, id);
        previews.push({ id, src: t.src, usage: undefined, els: t.els, css });
      }
    }
    renderPreviews();
    schedule(); // the box may have changed size
  }

  const onMessage: MessageHandlers = {
    "inspa:style-preview": (data) => {
      if (typeof data.src === "string" && Array.isArray(data.changes)) previewStyles(data.src, data.changes, data);
    },
  };

  return {
    onMessage,
    /** Drop every inspector preview and re-post the computed styles. */
    dropAll: dropInspectorPreviews,
    previewFix,
  };
}
