/**
 * Hold Z to zoom: a magnifier over the canvas while the key is down. A dragged box fits that area between the panels, a
 * click zooms one step in and ⌥-click one step out. It only covers the canvas, so the tool in use is still the tool in
 * use when Z is let go, and neither the pages nor the tools get the press.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import type { Camera, Insets } from "./camera.js";
import type { CameraMotion } from "./canvasCamera.js";
import { isTextField } from "./keys.js";
import { typingAhead } from "./overlay/typeAhead.js";
import { singleKeysOn } from "./singleKeys.js";
import { useViewApi } from "./stores.js";
import { areaCamera, clickCamera, isZoomKey } from "./zoomArea.js";

/** A press that moves less than this is a click. */
const CLICK_SLOP = 4;

type Point = { x: number; y: number };

interface ZoomHoldProps {
  root: RefObject<HTMLDivElement | null>;
  motion: CameraMotion;
  /** Set once the person moves the camera. */
  touched: RefObject<boolean>;
  safe: () => Insets;
  /** The camera kept inside the canvas's soft bounds. */
  bound: (camera: Camera) => Camera;
}

export function ZoomHold({ root, motion, touched, safe, bound }: ZoomHoldProps) {
  const view = useViewApi();
  const [held, setHeld] = useState(false);
  const [out, setOut] = useState(false);
  const [box, setBox] = useState<{ a: Point; b: Point } | null>(null);
  const press = useRef<{ id: number; a: Point; dragged: boolean } | null>(null);

  useEffect(() => {
    let on = false;
    // A button that is already down belongs to a drag of some tool: the magnifier doesn't take over in the middle of it.
    let down = false;
    const drop = () => {
      press.current = null;
      setBox(null);
    };
    const release = () => {
      on = false;
      drop();
      setHeld(false);
      setOut(false);
    };
    const onKey = (e: KeyboardEvent) => {
      // macOS sends no release of a key let go while ⌘ is down: ⌘ ends the hold.
      if (e.key === "Meta") return release();
      if (e.key === "Alt") return setOut(true);
      if (e.key === "Escape" && press.current) {
        e.preventDefault();
        return drop();
      }
      if (!isZoomKey(e)) return;
      if (!on) {
        const t = e.target as Element | null;
        if (down || e.defaultPrevented || e.isComposing || isTextField(t) || typingAhead() || !singleKeysOn()) return;
        // A menu's letters find its items, and a sheet covers the canvas.
        if (t?.closest?.('[role="menu"], [role="listbox"], [role="dialog"]') || view.getState().sheet) return;
        on = true;
        setOut(e.altKey);
        setHeld(true);
      }
      // The key's repeats too: to the canvas they would be input that stops the zoom under way.
      e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") setOut(false);
      else if (on && (e.code === "KeyZ" || e.key.toLowerCase() === "z")) release();
    };
    const onDown = () => (down = true);
    const onUp = () => (down = false);
    // On the window, capturing: ahead of the canvas, the tools and the pages' own listeners.
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      window.removeEventListener("blur", release);
    };
  }, [view]);

  if (!held) return null;

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = root.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    // The middle button and Space still pan (the canvas's own handlers).
    if (e.button !== 0 || root.current?.dataset.space !== undefined) return;
    e.preventDefault();
    motion.stop();
    press.current = { id: e.pointerId, a: local(e), dragged: false };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // No such pointer (a synthetic event).
    }
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    setOut(e.altKey);
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    const b = local(e);
    p.dragged ||= Math.hypot(b.x - p.a.x, b.y - p.a.y) >= CLICK_SLOP;
    if (p.dragged) setBox({ a: p.a, b });
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    const p = press.current;
    const el = root.current;
    if (!p || p.id !== e.pointerId || !el) return;
    press.current = null;
    setBox(null);
    touched.current = true;
    const camera = view.getState().camera;
    const to = p.dragged
      ? areaCamera(camera, p.a, local(e), el.clientWidth, el.clientHeight, safe())
      : clickCamera(camera, (motion.target() ?? camera).zoom, e.altKey ? -1 : 1, p.a);
    motion.glideTo(bound(to));
  };

  return (
    <div
      className="ed-zoom"
      data-testid="editor-zoom"
      data-out={out ? "" : undefined}
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        press.current = null;
        setBox(null);
      }}
    >
      {box && (
        <div
          className="ed-marquee"
          data-testid="editor-zoom-box"
          style={{
            transform: `translate(${Math.min(box.a.x, box.b.x)}px, ${Math.min(box.a.y, box.b.y)}px)`,
            width: Math.abs(box.b.x - box.a.x),
            height: Math.abs(box.b.y - box.a.y),
          }}
        />
      )}
    </div>
  );
}
