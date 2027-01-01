/**
 * The composer's selection chip (master doc › V3-08 Composer, Anatomy › Selection chip, CM-3; T-CM-03): a sel-blue chip
 * naming what the prompt targets: a component and its count ("StatusPill · 3"), a plain element in words, as the tab on
 * the page calls it ("Table cell"), or a frame ("Invoices"). An element that is its frame's root reads as the frame. The glyph (◇ ▢) is the chip's
 * kind, drawn by CSS, so the chip's words are only the name. Pure; Composer.tsx draws it.
 */
import type { Frame } from "../doc.js";
import { plainName } from "../inspector/context.js";
import type { PromptTarget } from "./Composer.js";

export type ChipKind = "component" | "frame";

export interface Chip {
  label: string;
  kind: ChipKind;
}

/** An element whose box covers its frame from the top-left corner: the page's root (App, a body wrapper), not a header across its top. */
export function isFrameRoot(t: PromptTarget, frame: Pick<Frame, "w" | "h"> | undefined): boolean {
  const b = t.element?.box;
  if (!b || !frame) return false;
  return b.x <= 1 && b.y <= 1 && b.width >= frame.w - 2 && b.height >= frame.h - 2;
}

/**
 * SR-3 (#1140), Focus = scope: the focused screen as the prompt's whole-screen target reads its route too
 * ("Invoices · /invoices"), so it is plain the prompt goes to that screen's page. Null when `t` isn't it.
 */
export function focusLabel(t: PromptTarget, frames: readonly Frame[], focused: string | null | undefined, landed?: string): string | null {
  if (!focused || t.element || t.frameId !== focused) return null;
  const frame = frames.find((f) => f.id === focused);
  // The page the frame shows now, when Interact took it elsewhere: that is where the prompt goes.
  return frame?.route && !frame.draft ? `${t.name} · ${landed ?? frame.route}` : null;
}

/** One target as the chip names it. */
function one(t: PromptTarget, frames: readonly Frame[], focused?: string | null, landed?: string): Chip {
  const frame = frames.find((f) => f.id === t.frameId);
  const screen = frame?.name ?? t.name;
  if (!t.element) return { label: focusLabel(t, frames, focused, landed) ?? t.name, kind: "frame" };
  // C07 (#1413): a shared section reads as itself (`site-header`, a diamond), though it spans its frame's top edge.
  if (t.section) return { label: t.section, kind: "component" };
  if (isFrameRoot(t, frame)) return { label: screen, kind: "frame" };
  return { label: t.element.isComponent ? t.name : plainName(t.name, false), kind: "component" };
}

/** The chip for all the targets; null with none. */
export function chipFor(targets: readonly PromptTarget[], frames: readonly Frame[]): Chip | null {
  if (!targets.length) return null;
  const chips = targets.map((t) => one(t, frames));
  const first = chips[0]!;
  if (chips.length === 1) return first;
  if (chips.every((c) => c.kind === first.kind && c.label === first.label)) return { label: `${first.label} · ${chips.length}`, kind: first.kind };
  return {
    label: `${chips.length} ${targets.every((t) => t.element) ? "elements" : "screens"}`,
    kind: targets.every((t) => t.element) ? "component" : "frame",
  };
}

/** The chips to draw: like targets fold into one counted chip; up to four different ones keep a chip each. */
export function chipsFor(
  targets: readonly PromptTarget[],
  frames: readonly Frame[],
  focused?: string | null,
  landed?: string,
): Array<Chip & { indexes: number[] }> {
  const out: Array<Chip & { indexes: number[] }> = [];
  targets.forEach((t, i) => {
    const c = one(t, frames, focused, landed);
    const same = out.find((o) => o.kind === c.kind && o.label.replace(/ · \d+$/, "") === c.label);
    if (same) {
      same.indexes.push(i);
      same.label = `${c.label} · ${same.indexes.length}`;
    } else out.push({ ...c, indexes: [i] });
  });
  if (out.length <= 4) return out;
  const all = chipFor(targets, frames)!;
  return [{ ...all, indexes: targets.map((_, i) => i) }];
}
