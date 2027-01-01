import { describe, expect, it } from "vitest";
import { CAMERA_MAX_ZOOM, CAMERA_MIN_ZOOM, toCanvas } from "./camera.js";
import { areaCamera, clickCamera, isZoomKey } from "./zoomArea.js";

const press = (key: string, code = "KeyZ", mods: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>> = {}) => ({
  key,
  code,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe("the zoom key", () => {
  it.each([
    ["z", press("z"), true],
    ["caps lock", press("Z"), true],
    ["a German layout's Z, where Y is", press("z", "KeyY"), true],
    ["the German Y, where Z is", press("y"), false],
    ["a Cyrillic layout", press("я"), true],
    ["⌥ on a Mac", press("Ω", "KeyZ", { altKey: true }), true],
    ["⌘Z", press("z", "KeyZ", { metaKey: true }), false],
    ["Ctrl+Z", press("z", "KeyZ", { ctrlKey: true }), false],
    ["⇧Z", press("Z", "KeyZ", { shiftKey: true }), false],
    ["another letter", press("x", "KeyX"), false],
  ])("%s", (_name, e, is) => expect(isZoomKey(e)).toBe(is));
});

const cam = { x: 100, y: 50, zoom: 0.5 };
const insets = { top: 80, right: 300, bottom: 100, left: 260 };

describe("the dragged area", () => {
  it("is fitted and centred between the panels, whichever corner the drag began at", () => {
    const a = { x: 400, y: 300 };
    const b = { x: 500, y: 350 };
    const to = areaCamera(cam, a, b, 1440, 900, insets);
    expect(areaCamera(cam, b, a, 1440, 900, insets)).toEqual(to);
    // 200 × 100 canvas px in 880 × 720: the width binds, capped at 400%.
    expect(to.zoom).toBe(CAMERA_MAX_ZOOM);
    const centre = toCanvas(to, 260 + 880 / 2, 80 + 720 / 2);
    expect(centre.x).toBeCloseTo(toCanvas(cam, 450, 325).x);
    expect(centre.y).toBeCloseTo(toCanvas(cam, 450, 325).y);
  });

  it("shows the whole of a large area", () => {
    const to = areaCamera(cam, { x: 0, y: 0 }, { x: 1440, y: 900 }, 1440, 900, insets);
    expect(to.zoom).toBeCloseTo((880 / 2880) * 1);
  });
});

describe("a click", () => {
  const at = { x: 700, y: 400 };
  it.each([
    [1 as const, 0.75],
    [-1 as const, 0.25],
  ])("steps %i about the pointer", (dir, zoom) => {
    const to = clickCamera(cam, cam.zoom, dir, at);
    expect(to.zoom).toBe(zoom);
    expect(toCanvas(to, at.x, at.y)).toEqual(toCanvas(cam, at.x, at.y));
  });

  it("counts from where a running move is going, and stops at the ends of the range", () => {
    expect(clickCamera(cam, 0.75, 1, at).zoom).toBe(1);
    expect(clickCamera(cam, CAMERA_MAX_ZOOM, 1, at).zoom).toBe(CAMERA_MAX_ZOOM);
    expect(clickCamera(cam, CAMERA_MIN_ZOOM, -1, at).zoom).toBe(CAMERA_MIN_ZOOM);
  });
});
