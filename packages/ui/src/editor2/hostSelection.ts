/**
 * What the designer has selected, told to the server (`PUT /api/selection`), so "this" means the same element to an
 * agent outside Inspa: the MCP tool `get_selection` answers from it. The server also gets its own agent ready on it.
 */
import type { DocStore, OverlayCommands } from "@inspa/editor";
import { noteFollowed, noteFoundAgain, notePicked, onPlaceLost, withSelection } from "../api/source-rev.js";

type ElementRef = Parameters<NonNullable<OverlayCommands["selected"]>>[0][number];

/** The server only answers with a location the page has proven (`withSelection`). Clicking through elements sends the last one only. */
const SETTLE_MS = 150;

/** The request body for `elements`; null when nothing is selected. The first is the primary one. */
export function selectionBody(elements: readonly ElementRef[], page?: string) {
  const [first, ...rest] = elements;
  if (!first) return null;
  return {
    src: first.src,
    ...(first.isComponent ? { component: first.name } : {}),
    ...(first.usage ? { usage: first.usage } : {}),
    also: [...new Set(rest.map((e) => e.src))].filter((src) => src !== first.src),
    ...(page ? { page } : {}),
  };
}

/** Every place in the code `elements` are known by. */
const placesOf = (elements: readonly ElementRef[]) => elements.flatMap((e) => [e.src, ...(e.usage ? [e.usage] : []), ...(e.sites ?? [])]);

export function createHostSelection(
  doc: DocStore,
  fetchImpl: typeof fetch = withSelection((...a) => fetch(...a)),
): Required<Pick<OverlayCommands, "selected" | "followed" | "onLost">> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sent = "null";
  const tell = (elements: readonly ElementRef[]) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const page = doc.getState().frames.find((f) => f.id === elements[0]?.frameId)?.route;
      const body = JSON.stringify(selectionBody(elements, page));
      if (body === sent) return;
      sent = body;
      void fetchImpl("/api/selection", { method: "PUT", headers: { "content-type": "application/json" }, body }).catch(() => {
        sent = ""; // not told: the next selection is sent whatever it is
      });
    }, SETTLE_MS);
  };
  return {
    onLost: onPlaceLost,
    selected(elements, picked = true) {
      const src = elements[0]?.src ?? null;
      if (picked) notePicked(src, placesOf(elements));
      else noteFoundAgain(src, placesOf(elements));
      tell(elements);
    },
    followed(elements) {
      noteFollowed(placesOf(elements));
      // Told before the delete was written, its place was refused.
      sent = "";
      tell(elements);
    },
  };
}
