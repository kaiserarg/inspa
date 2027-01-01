/**
 * What was copied last: elements of a page, or drawings. ⌘V pastes the newer of the two. Copied elements are kept by the
 * browser too, so another tab, or another design, can paste them. They are not on the system's clipboard: outside Inspa
 * their code would come without what it needs.
 */
import type { ClipSchema } from "@inspa/protocol";

/** Copied elements, as the host's `copy` gave them. */
export type ElementClip = ReturnType<(typeof ClipSchema)["parse"]>;

const KEY = "inspa:copied";
let held: { at: number; clip: ElementClip } | null = null;
let drawingAt = 0;

export function holdElements(clip: ElementClip): void {
  held = { at: Date.now(), clip };
  try {
    localStorage.setItem(KEY, JSON.stringify(held));
  } catch {
    // Too big, or a private window: this tab can still paste it.
  }
}

/** Drawings were copied: they are what ⌘V pastes now. */
export function drawingsCopied(): void {
  drawingAt = Date.now();
}

/** The elements ⌘V pastes, or null when nothing was copied, or drawings were after them. */
export function copiedElements(): ElementClip | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as typeof held;
    if (kept && kept.at > (held?.at ?? 0) && Array.isArray(kept.clip?.items) && kept.clip.items.length) held = kept;
  } catch {
    // Nothing another tab kept.
  }
  return held && held.at >= drawingAt ? held.clip : null;
}
