/**
 * The reviewer's canvas: the design's pages side by side. The wheel and a drag move it, ⌘ or Ctrl with the wheel and a
 * pinch zoom, a click opens a page. Only the open page takes the pointer and the keyboard; the others are looked at.
 *
 * As in the editor's canvas, the camera is written to the page from the store, not through React.
 */
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { boundCamera, type Camera, fitFrames, gridSpacing, stepCamera, toCanvas, zoomCameraTo } from "../camera.js";
import { canvasSafeArea, createCameraMotion, listenPinch, openPageCamera } from "../canvasCamera.js";
import { chromeScale, type Frame, frameBounds, zoomAt } from "../doc.js";
import { ExpandButton } from "../frames/ExpandButton.js";
import { sizeText } from "../frames/sizes.js";
import { isTextField } from "../keys.js";
import { Navigator } from "../Navigator.js";
import { useDoc, useDocApi, useView, useViewApi } from "../stores.js";
import { Pins } from "./comments/Pins.js";
import { CommentsContext } from "./comments/store.js";
import { DesignFrame } from "./DesignFrame.js";
import { runningPages } from "./place.js";

/** A press that moves less than this is a click. */
const CLICK_SLOP = 4;
/** The camera has to rest this long before the pages it came to start. */
const REST_MS = 150;

export function ReviewCanvas({ starts, version }: { starts: Readonly<Record<string, number>>; version: number }) {
  const view = useViewApi();
  const doc = useDocApi();
  const frames = useDoc((s) => s.frames);
  const open = useView((s) => s.focusedFrame);
  const root = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const motion = useMemo(
    () =>
      createCameraMotion(
        view,
        () => ({ w: root.current?.clientWidth ?? 0, h: root.current?.clientHeight ?? 0 }),
        () => frameBounds(doc.getState().frames),
      ),
    [view, doc],
  );
  useEffect(() => () => motion.stop(), [motion]);

  /** All the pages, or the open one, in the free part of the window. */
  const fitted = useCallback((): Camera | null => {
    const el = root.current;
    if (!el) return null;
    const pages = doc.getState().frames;
    const page = pages.find((f) => f.id === view.getState().focusedFrame);
    return page ? openPageCamera(el, page) : fitFrames(pages, el.clientWidth, el.clientHeight, canvasSafeArea(el));
  }, [doc, view]);
  const fit = useCallback(() => {
    const to = fitted();
    if (to) motion.glideTo(to);
  }, [fitted, motion]);
  const stop = useCallback(() => motion.stop(), [motion]);
  const settle = useCallback(() => motion.settle(), [motion]);

  useCameraWriter(root, world);
  useLayoutEffect(() => {
    const to = fitted();
    if (to) view.getState().setCamera(to, "open");
  }, [fitted, view]);
  useOpenPage(root, motion, fitted);
  useInput(root, motion, fit);
  const running = useRunning(root);

  return (
    <main
      ref={root}
      className="ed-canvas"
      aria-label={`Canvas, ${frames.length} ${frames.length === 1 ? "page" : "pages"}`}
      data-testid="editor-canvas"
      data-focused-any={open ? "" : undefined}
    >
      <div ref={world} className="ed-world">
        {/* biome-ignore lint/a11y/useSemanticElements: placed on the canvas as the editor's pages are, which are this too */}
        <div className="ed-frames" role="list" aria-label="Pages">
          {frames.map((f) => (
            <Page key={f.id} frame={f} open={open === f.id} runs={running.includes(f.id)} start={starts[f.id] ?? 0} version={version} />
          ))}
        </div>
      </div>
      <Navigator onFit={fit} onInput={stop} onSettle={settle} canvas={root} selection={false} />
    </main>
  );
}

const Page = memo(function Page({ frame: f, open, runs, start, version }: { frame: Frame; open: boolean; runs: boolean; start: number; version: number }) {
  const view = useViewApi();
  const comments = useContext(CommentsContext);
  return (
    // biome-ignore lint/a11y/useSemanticElements: see the list
    <div
      className="ed-fr"
      role="listitem"
      aria-label={`${f.name}, ${sizeText(f.w, f.h)}`}
      data-frame={f.id}
      data-focused={open ? "" : undefined}
      data-testid="editor-frame"
      style={{ left: f.x, top: f.y, width: f.w, height: f.h, ["--ed-w" as string]: f.w }}
    >
      <div className="v-fh">
        <b>{f.name}</b>
        <span className="m ed-fh-route">{sizeText(f.w, f.h)}</span>
        <ExpandButton name={f.name} onClick={() => view.getState().focusFrame(f.id)} />
      </div>
      {/* Looked at only: a page can't take the keyboard until it is opened. */}
      <div className="ed-frame" inert={!open}>
        {runs && f.src ? (
          <DesignFrame key={start} id={f.id} name={f.name} url={f.src} w={f.w} h={f.h} />
        ) : (
          <div className="ed-frame-note">Open this page to see it</div>
        )}
      </div>
      {comments && <Pins page={f} version={version} />}
    </div>
  );
});

function useCameraWriter(root: React.RefObject<HTMLElement | null>, world: React.RefObject<HTMLElement | null>) {
  const view = useViewApi();
  useLayoutEffect(() => {
    let last: Camera | null = null;
    const write = () => {
      const { camera } = view.getState();
      const [r, w] = [root.current, world.current];
      if (camera === last || !r || !w) return;
      last = camera;
      const { x, y, zoom } = camera;
      w.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
      r.style.setProperty("--k-zoom", String(zoom));
      r.style.setProperty("--ed-px", `${1 / zoom}px`);
      r.style.setProperty("--ed-chrome", String(chromeScale(zoom)));
      const grid = gridSpacing(zoom);
      r.dataset.grid = grid ? String(grid) : "none";
      r.style.backgroundSize = grid ? `${grid * zoom}px ${grid * zoom}px` : "";
      r.style.backgroundPosition = `${x}px ${y}px`;
    };
    write();
    return view.subscribe(write);
  }, [view, root, world]);
}

/** Opening a page goes to it, closing it goes back to where the person was. */
function useOpenPage(root: React.RefObject<HTMLElement | null>, motion: ReturnType<typeof createCameraMotion>, fitted: () => Camera | null) {
  const view = useViewApi();
  const open = useView((s) => s.focusedFrame);
  const size = useDoc((s) => {
    const f = s.frames.find((x) => x.id === open);
    return f && `${f.w}x${f.h}`;
  });
  const back = useRef<{ camera: Camera; id: string } | null>(null);
  useEffect(() => {
    if (open) {
      back.current = { camera: back.current?.camera ?? view.getState().camera, id: open };
      const to = fitted();
      if (to) motion.fly(to);
    } else if (back.current) {
      motion.fly(back.current.camera, "user");
      // The bar that had the keyboard is gone: back to the page's own button.
      if (document.activeElement === document.body)
        root.current?.querySelector<HTMLElement>(`[data-frame="${back.current.id}"] .ed-expand`)?.focus({ preventScroll: true });
      back.current = null;
    }
  }, [open, size, view, motion, fitted, root]);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // The window changed: an open page stays fitted, and so do all the pages until the person moves them.
    let fit = view.getState().camera;
    const ro = new ResizeObserver(() => {
      const { camera, focusedFrame, setCamera } = view.getState();
      const to = focusedFrame || camera === fit ? fitted() : null;
      if (!to) return;
      motion.stop();
      setCamera(to, "fit");
      if (!focusedFrame) fit = view.getState().camera;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [view, motion, fitted, root]);
}

/** The pages that run, chosen anew whenever the camera rests. */
function useRunning(root: React.RefObject<HTMLElement | null>): readonly string[] {
  const view = useViewApi();
  const doc = useDocApi();
  const [running, setRunning] = useState<readonly string[]>([]);
  useEffect(() => {
    const choose = () => {
      const el = root.current;
      if (!el) return;
      const { camera: c, focusedFrame } = view.getState();
      const sight = { ...toCanvas(c, 0, 0), w: el.clientWidth / c.zoom, h: el.clientHeight / c.zoom };
      setRunning((before) => runningPages(doc.getState().frames, sight, focusedFrame, before));
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(choose, REST_MS);
    };
    choose();
    const off = view.subscribe((s, was) => {
      if (s.focusedFrame !== was.focusedFrame) choose();
      else if (s.camera !== was.camera) later();
    });
    window.addEventListener("resize", later);
    return () => {
      clearTimeout(timer);
      off();
      window.removeEventListener("resize", later);
    };
  }, [view, doc, root]);
  return running;
}

function useInput(root: React.RefObject<HTMLElement | null>, motion: ReturnType<typeof createCameraMotion>, fit: () => void) {
  const view = useViewApi();
  const doc = useDocApi();
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const cam = () => view.getState().camera;
    const set = (c: Camera) => view.getState().setCamera(c, "user");
    const local = (e: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const zoomBy = (factor: number, clientX: number, clientY: number) => {
      const p = local({ clientX, clientY });
      set(zoomAt(cam(), factor, p.x, p.y));
    };
    const pinch = listenPinch(el, { zoomBy, stop: () => motion.stop(), settleSoon: () => motion.settleSoon() });
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      motion.stop();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      const [dx, dy] = [e.deltaX * unit, e.deltaY * unit];
      if (e.ctrlKey || e.metaKey) {
        if (pinch.active()) return;
        zoomBy(Math.exp(-Math.max(-50, Math.min(50, dy)) * 0.01), e.clientX, e.clientY);
      } else set({ ...cam(), x: cam().x - dx, y: cam().y - dy });
      motion.settleSoon();
    };

    let drag: { id: number; x: number; y: number; from: Camera; page: string | undefined; moved: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (e.button > 1 || t.closest(".ed-isl, .ed-pop, button")) return;
      e.preventDefault();
      // Preventing the press also keeps a text field from hearing that the person left it.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      motion.stop();
      const page = e.button === 0 ? t.closest<HTMLElement>("[data-frame]")?.dataset.frame : undefined;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: cam(), page, moved: false };
      el.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
      if (!drag.moved && Math.hypot(dx, dy) < CLICK_SLOP) return;
      drag.moved = true;
      el.dataset.panning = "";
      set({ ...drag.from, x: drag.from.x + dx, y: drag.from.y + dy });
    };
    const onUp = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      const { moved, page } = drag;
      drag = null;
      delete el.dataset.panning;
      if (moved) motion.settle();
      else if (page && e.type === "pointerup") view.getState().focusFrame(page);
    };

    // A page reached with Tab comes into sight.
    const onFocus = (e: FocusEvent) => {
      const t = e.target as Element;
      const id = t.closest<HTMLElement>("[data-frame]")?.dataset.frame;
      const f = doc.getState().frames.find((x) => x.id === id);
      if (!f || view.getState().focusedFrame || !t.matches(":focus-visible")) return;
      const c = motion.target() ?? cam();
      const s = canvasSafeArea(el);
      const [left, top] = [f.x * c.zoom + c.x, f.y * c.zoom + c.y];
      if (left >= s.left && top >= s.top && left + f.w * c.zoom <= el.clientWidth - s.right && top + f.h * c.zoom <= el.clientHeight - s.bottom) return;
      motion.glideTo({ zoom: c.zoom, x: el.clientWidth / 2 - (f.x + f.w / 2) * c.zoom, y: el.clientHeight / 2 - (f.y + f.h / 2) * c.zoom });
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTextField(e.target) || e.altKey) return;
      const mod = e.metaKey || e.ctrlKey;
      const [w, h] = [el.clientWidth, el.clientHeight];
      const from = () => motion.target() ?? cam();
      const glide = (c: Camera) => motion.glideTo(boundCamera(c, frameBounds(doc.getState().frames), w, h));
      if (mod && ["=", "+"].includes(e.key)) glide(stepCamera(from(), 1, w / 2, h / 2));
      else if (mod && ["-", "_"].includes(e.key)) glide(stepCamera(from(), -1, w / 2, h / 2));
      else if (mod && e.key === "0") glide(zoomCameraTo(from(), 1, w / 2, h / 2));
      else if (!mod && e.shiftKey && e.code === "Digit1") fit();
      else if (!mod && e.key === "Escape" && !view.getState().popover && view.getState().focusedFrame) view.getState().focusFrame(null);
      else return;
      e.preventDefault();
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("focusin", onFocus);
    document.addEventListener("keydown", onKey);
    return () => {
      pinch.detach();
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("focusin", onFocus);
      document.removeEventListener("keydown", onKey);
    };
  }, [view, doc, root, motion, fit]);
}
