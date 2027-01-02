/**
 * On a page of the reviewer's canvas: the pins of its comments, and, while the person picks a place for a new one, a
 * sheet over the page that takes the press. So the design's page never hears that press, and only says what is there.
 */
import type { PinPlace } from "@inspa/protocol";
import { placeWords } from "@inspa/protocol";
import { type PointerEvent, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Frame } from "../../doc.js";
import { useDoc, useView } from "../../stores.js";
import { tip } from "../../surfaces/tips.js";
import type { Found } from "./pageTalk.js";
import { type Numbered, numbered, type PageRef, spotOf } from "./places.js";
import { PageFiles, useComments, useCommentsApi } from "./store.js";

/** The design's pages as comments know them, by the ids they have on the canvas. */
export function usePageRefs(): PageRef[] {
  const frames = useDoc((s) => s.frames);
  const files = useContext(PageFiles);
  return useMemo(() => frames.map((f) => ({ id: f.id, name: f.name, src: files[f.id]! })), [frames, files]);
}

export function useNumbered(): Numbered[] {
  const pages = usePageRefs();
  const remarks = useComments((s) => s.on?.remarks);
  const drafts = useComments((s) => s.drafts);
  return useMemo(() => numbered(remarks ?? [], drafts, pages), [remarks, drafts, pages]);
}

export function Pins({ page, version }: { page: Frame; version: number }) {
  const api = useCommentsApi();
  const all = useNumbered();
  const mine = useMemo(() => all.filter((c) => c.page?.id === page.id), [all, page.id]);
  const seen = useComments((s) => s.seen[page.id]);
  const home = useComments((s) => s.homes[page.id]);
  const current = useComments((s) => s.current);
  const picking = useComments((s) => s.picking);

  // By their ids, so that typing in a comment asks the page nothing.
  const tracked = JSON.stringify(mine.length ? mine.flatMap(({ id, place }) => (place.part ? [{ key: id, part: place.part }] : [])) : null);
  useEffect(() => api.talks.get(page.id)?.track(JSON.parse(tracked)), [api, page.id, tracked, home]);

  // One picked in the list is brought into sight in a page that is open.
  const open = useView((s) => s.focusedFrame === page.id);
  const here = mine.some((c) => c.id === current);
  const known = !!seen;
  useEffect(() => {
    if (open && here && known && current) api.talks.get(page.id)?.show(current);
  }, [api, page.id, open, here, known, current]);

  let gone = 0;
  return (
    <>
      {picking && <PickSheet page={page} version={version} home={home} />}
      {mine.map((c) => {
        const spot = spotOf(c, seen, home, page);
        if (!spot) return null;
        const at = spot === "gone" ? { x: 0, y: 0 } : spot;
        return (
          <button
            key={c.id}
            type="button"
            className="v-pin rv-pin"
            style={{ left: at.x, top: at.y, ["--rv-row" as string]: spot === "gone" ? gone++ : undefined }}
            data-gone={spot === "gone" ? "" : undefined}
            data-draft={c.draft ? "" : undefined}
            data-current={c.id === current ? "" : undefined}
            aria-label={`Comment ${c.n}, ${placeWords(c.place)}${spot === "gone" ? ", which isn't on the page now" : ""}`}
            {...tip(spot === "gone" ? "Its part isn't on the page now" : c.draft ? "Your comment" : c.remark.author)}
            data-testid="reviewer-pin"
            onClick={() => api.choose(c.id)}
          >
            {c.n}
          </button>
        );
      })}
    </>
  );
}

const share = (v: number, of: number) => Math.round(Math.min(1, Math.max(0, of ? v / of : 0)) * 1000) / 1000;

function PickSheet({ page, version, home }: { page: Frame; version: number; home: string | undefined }) {
  const api = useCommentsApi();
  const file = useContext(PageFiles)[page.id]!;
  const open = useView((s) => s.focusedFrame === page.id);
  const sheet = useRef<HTMLButtonElement>(null);
  const [over, setOver] = useState<Found | null>(null);
  /** Where the pointer is, and whether the page is being asked: one question at a time. */
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const asking = useRef(false);

  const pointOf = (e: { clientX: number; clientY: number }) => {
    const r = sheet.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * page.w) / r.width, y: ((e.clientY - r.top) * page.h) / r.height };
  };
  const onMove = async (e: PointerEvent) => {
    pointer.current = pointOf(e);
    if (asking.current) return;
    asking.current = true;
    let asked: { x: number; y: number } | null = null;
    while (pointer.current && pointer.current !== asked) {
      asked = pointer.current;
      const found = (await api.talks.get(page.id)?.at(asked.x, asked.y)) ?? null;
      if (pointer.current) setOver(found);
    }
    asking.current = false;
  };
  useEffect(
    () => () => {
      pointer.current = null;
    },
    [],
  );

  // An open page can be scrolled to the part. On the canvas the wheel moves the canvas.
  useEffect(() => {
    const el = sheet.current;
    if (!el || !open) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? page.h : 1;
      const p = pointOf(e);
      api.talks.get(page.id)?.scroll(p.x, p.y, e.deltaX * unit, e.deltaY * unit);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const put = (place: Omit<PinPlace, "page" | "src">) => api.add({ page: page.name, src: file, ...place }, version);
  const placing = useRef(false);
  return (
    <>
      <button
        ref={sheet}
        type="button"
        className="rv-pick"
        aria-label={`Comment on ${page.name}`}
        data-testid="reviewer-pick"
        onPointerMove={(e) => void onMove(e)}
        onPointerLeave={() => {
          pointer.current = null;
          setOver(null);
        }}
        onClick={async (e) => {
          const at = api.store.getState().seen[page.id]?.at;
          const elsewhere = at && at !== home ? { at } : {};
          // From the keyboard: about the whole page.
          if (e.detail === 0) return put({ ...elsewhere, x: 0.5, y: 0 });
          if (placing.current) return;
          placing.current = true;
          const p = pointOf(e);
          const found = await api.talks.get(page.id)?.at(p.x, p.y);
          placing.current = false;
          if (!api.store.getState().picking) return;
          if (!found) return put({ ...elsewhere, x: share(p.x, page.w), y: share(p.y, page.h) });
          const { box, part } = found;
          put({ ...(home && found.at !== home ? { at: found.at } : {}), part, x: share(p.x - box.x, box.w), y: share(p.y - box.y, box.h) });
        }}
      />
      {over && <i className="rv-part" aria-hidden="true" style={{ left: over.box.x, top: over.box.y, width: over.box.w, height: over.box.h }} />}
    </>
  );
}
