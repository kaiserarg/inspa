// Playwright project `zoom-to-area` (derived from this file, see e2e/projects.mjs): hold Z to zoom, on examples/ledgerly
// with the real daemon and INSPA_AGENT=fake. A drag fits the area, a click steps in and ⌥-click out, the tool in use
// stays in use, and a Z typed in a field is a letter.
import type { ChildProcess } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { killTree, makeDemoCopy, removeDir, seedWorkspace, startInspa } from "./helpers";

const WORKSPACE = {
  schemaVersion: 2,
  screens: [
    { id: "s1", route: "/dashboard", label: "Dashboard", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 },
    { id: "s2", route: "/invoices", label: "Invoices", viewport: "desktop", x: 1440, y: 0, w: 1280, h: 800 },
  ],
  flows: [],
};

let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  test.setTimeout(120_000);
  app = makeDemoCopy(".e2e-zoom-to-area-");
  seedWorkspace(app, WORKSPACE);
  const started = await startInspa(app);
  inspa = started.child;
  baseUrl = started.url;
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
});

async function open(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("inspa.editor.welcomed", "1"));
  await page.goto(baseUrl);
  await expect(page.getByTestId("editor-frame")).toHaveCount(2, { timeout: 30_000 });
  await expect(page.getByTestId("editor-canvas")).toHaveAttribute("data-placed", "", { timeout: 15_000 });
  await cameraStill(page);
}

async function camera(page: Page) {
  const t = await page.locator("[data-world]").evaluate((w) => (w as HTMLElement).style.transform);
  const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(t)!;
  return { x: Number(m[1]), y: Number(m[2]), zoom: Number(m[3]) };
}

/** Waits until the world layer's transform has been the same for ten frames running (or 5 s). */
async function cameraStill(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const w = document.querySelector<HTMLElement>("[data-world]");
        let last = "";
        let same = 0;
        const t0 = performance.now();
        const tick = () => {
          const t = w?.style.transform ?? "";
          same = t === last ? same + 1 : 0;
          last = t;
          if (same >= 10 || performance.now() - t0 > 5000) return resolve();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}

const zoomLayer = (page: Page) => page.getByTestId("editor-zoom");

test("drag fits the area, a click steps in, ⌥-click out, and the tool stays", async ({ page }, info) => {
  await open(page);
  const tools = page.getByTestId("editor-tools");
  await page.keyboard.press("r");
  await expect(tools).toHaveAttribute("data-tool", "draw");
  const start = await camera(page);
  const frame = (await page.locator('[data-frame="s1"]').boundingBox())!;

  await page.keyboard.down("z");
  await expect(zoomLayer(page)).toHaveCSS("cursor", "zoom-in");
  // A drag over the middle half of the first page.
  await page.mouse.move(frame.x + frame.width * 0.25, frame.y + frame.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width * 0.75, frame.y + frame.height * 0.75, { steps: 5 });
  await expect(page.getByTestId("editor-zoom-box")).toBeVisible();
  await page.screenshot({ path: info.outputPath("zoom-drag.png") });
  await page.mouse.up();
  await cameraStill(page);
  const fitted = await camera(page);
  expect(fitted.zoom).toBeGreaterThan(start.zoom * 1.5);
  const after = (await page.locator('[data-frame="s1"]').boundingBox())!;
  // The dragged half is whole in the window, and the page's middle is near the middle of the room between the panels.
  expect(after.width * 0.5).toBeLessThanOrEqual(1440);
  expect(Math.abs(after.x + after.width / 2 - 720)).toBeLessThan(360);
  await page.screenshot({ path: info.outputPath("zoom-fitted.png") });

  // A click: one step in, the clicked point staying put. ⌥-click: one step out.
  const at = { x: 720, y: 400 };
  await page.mouse.click(at.x, at.y);
  await cameraStill(page);
  const inner = await camera(page);
  expect(inner.zoom).toBeGreaterThan(fitted.zoom);
  await page.keyboard.down("Alt");
  await expect(zoomLayer(page)).toHaveCSS("cursor", "zoom-out");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.up("Alt");
  await cameraStill(page);
  expect((await camera(page)).zoom).toBeLessThan(inner.zoom);

  await page.keyboard.up("z");
  await expect(zoomLayer(page)).toHaveCount(0);
  await expect(tools).toHaveAttribute("data-tool", "draw");
  // Nothing was drawn by those presses.
  await expect(page.locator("[data-layer]")).toHaveCount(0);
});

test("a Z typed in a field is a letter, and the one-letter switch turns the magnifier off", async ({ page, context }) => {
  await open(page);
  const before = await camera(page);
  await page.keyboard.press("ControlOrMeta+k");
  const field = page.locator("textarea, [contenteditable='true']").and(page.locator(":focus"));
  await expect(field).toHaveCount(1);
  await page.keyboard.down("z");
  await expect(zoomLayer(page)).toHaveCount(0);
  await page.keyboard.up("z");
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLTextAreaElement).value ?? document.activeElement!.textContent)).toBe("z");
  expect(await camera(page)).toEqual(before);

  // ⌘Z in the canvas is undo, not the magnifier.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.down("ControlOrMeta");
  await page.keyboard.down("z");
  await expect(zoomLayer(page)).toHaveCount(0);
  await page.keyboard.up("z");
  await page.keyboard.up("ControlOrMeta");

  await context.addCookies([{ name: "inspa-single-keys", value: "off", url: baseUrl }]);
  await page.keyboard.down("z");
  await expect(zoomLayer(page)).toHaveCount(0);
  await page.keyboard.up("z");
});

test("with reduced motion the camera is there at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const before = await camera(page);
  await page.keyboard.down("z");
  await page.mouse.click(720, 400);
  // No spring to wait for: two frames to write it.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const at = await camera(page);
  expect(at.zoom).toBeGreaterThan(before.zoom);
  await cameraStill(page);
  expect(await camera(page)).toEqual(at);
  await page.keyboard.up("z");
});
