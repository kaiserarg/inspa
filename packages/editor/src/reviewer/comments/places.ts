/** Which comment is on which page of the version that is shown, and where its pin goes. Pure, so it is tested without a page. */
import type { PinDraft, PinnedRemark, PinPlace } from "@inspa/protocol";
import type { Seen } from "./pageTalk.js";

export interface PageRef {
  id: string;
  name: string;
  /** Its file in the package. */
  src: string;
}

/** A page keeps its file from version to version, or else its name. */
export function pageOf(place: PinPlace, pages: readonly PageRef[]): PageRef | undefined {
  const sameFile = pages.filter((p) => p.src === place.src);
  return sameFile.find((p) => p.name === place.page) ?? sameFile[0] ?? pages.find((p) => p.name === place.page);
}

/** A comment with its number, the same on its pin and in the list. */
export type Numbered = { n: number; id: string; place: PinPlace; page: PageRef | undefined } & (
  | { draft: PinDraft & { tried?: true }; remark?: undefined }
  | { remark: PinnedRemark; draft?: undefined }
);

/** What is on the pull request, oldest first, then the drafts. */
export function numbered(remarks: readonly PinnedRemark[], drafts: readonly (PinDraft & { tried?: true })[], pages: readonly PageRef[]): Numbered[] {
  const placed = remarks.flatMap((remark) => (remark.place ? [{ id: remark.id, place: remark.place, remark }] : []));
  return [...placed, ...drafts.map((draft) => ({ id: draft.id, place: draft.place, draft }))].map((c, i) => ({
    ...c,
    n: i + 1,
    page: pageOf(c.place, pages),
  }));
}

/** `gone`: its part isn't on the page now, so its pin waits at the page's corner. Null: not in sight, or not known yet. */
export type Spot = { x: number; y: number } | "gone" | null;

/** `home`: the address the page opens with. */
export function spotOf(c: Pick<Numbered, "id" | "place">, seen: Seen | undefined, home: string | undefined, size: { w: number; h: number }): Spot {
  const { place } = c;
  const here = !seen || seen.at === (place.at ?? home);
  if (!place.part) return here ? { x: place.x * size.w, y: place.y * size.h } : "gone";
  if (!seen) return null;
  const box = here ? seen.spots[c.id] : null;
  if (!box) return "gone";
  const at = { x: box.x + place.x * box.w, y: box.y + place.y * box.h };
  return at.x >= 0 && at.y >= 0 && at.x <= size.w && at.y <= size.h ? at : null;
}
