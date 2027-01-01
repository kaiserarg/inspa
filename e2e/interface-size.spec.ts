// Playwright project `interface-size` (derived from this file, see e2e/projects.mjs): Settings › Interface size on
// examples/ledgerly's Invoices.
//   1. 125% makes the chrome larger and leaves the page on the canvas as it was: its rect, its own viewport and an
//      element's rect in it. It is kept over a reload.
//   2. At 125% a click picks the element under it, the outline lands on it, and dragging its edge resizes it by the
//      pointer's distance at the canvas's zoom.
//   3. At 150% in a window of 1280 by 820, Settings and the zoom menu reach every control, by scrolling; a tooltip
//      and the canvas's menu open where they belong.
//   4. In Inspa's window, a size picked in a tab is Home's too; the tab starts under the strip and is zoomed once.
import type { ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openFolder, startLauncher, tabInFront } from "./launcher-helpers.js";
import { designDir, killTree, makeDemoCopy, removeDir, seedWorkspace, startInspa } from "./helpers";

const WORKSPACE = {
  schemaVersion: 2,
  screens: [{ id: "s2", route: "/invoices", label: "Invoices", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 }],
  sections: [],
  flows: [],
};
const ACTIONS = ".page-header__actions";

let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  app = makeDemoCopy(".e2e-interface-size-");
  seedWorkspace(app, WORKSPACE);
  const started = await startInspa(app);
  inspa = started.child;
  baseUrl = started.url;
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
  expect(app && existsSync(app), `demo copy ${app} should be removed`).toBeFalsy();
});

const css = () => readFileSync(join(designDir(app), "src", "layout", "PageHeader.css"), "utf8");

async function ready(page: Page) {
  await expect(page.locator("iframe.ed-app")).toHaveAttribute("data-loaded", "", { timeout: 60_000 });
  await expect(page.frameLocator("iframe.ed-app").locator(".pill").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("editor-overlay")).toHaveAttribute("data-boxes", /[1-9]/, { timeout: 30_000 });
}

async function open(page: Page) {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.addInitScript(() => localStorage.setItem("inspa.editor.welcomed", "1"));
  await page.goto(baseUrl);
  await ready(page);
  await page.keyboard.press("e");
  await page.keyboard.press("Control+0");
  await expect(page.getByTestId("editor-zoom-pct")).toHaveText("100%");
  await settled(page);
}

/** The camera has stopped: the frame is where it was 300 ms ago. */
async function settled(page: Page) {
  await expect
    .poll(async () => {
      const a = await rectOf(page.locator("iframe.ed-app"));
      await page.waitForTimeout(300);
      const b = await rectOf(page.locator("iframe.ed-app"));
      return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width);
    })
    .toBeLessThan(0.1);
}

async function pick(page: Page, size: string) {
  await page.keyboard.press("Control+,");
  const group = page.getByTestId("settings").getByRole("group", { name: "Interface size" });
  await group.getByRole("button", { name: size }).click();
  await expect(group.getByRole("button", { name: size })).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("settings").getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("settings")).toHaveCount(0);
}

type Rect = { x: number; y: number; width: number; height: number };
const rectOf = (l: Locator): Promise<Rect> =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  });

/** `selector`'s rect on screen: the frame's, plus the element's inside it times the canvas's zoom. */
async function onScreen(page: Page, selector: string): Promise<Rect> {
  const f = await page.locator("iframe.ed-app").evaluate((el: HTMLIFrameElement) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, k: r.width / el.offsetWidth };
  });
  const r = await rectOf(page.frameLocator("iframe.ed-app").locator(selector).first());
  return { x: f.x + r.x * f.k, y: f.y + r.y * f.k, width: r.width * f.k, height: r.height * f.k };
}

function near(a: Rect, b: Rect) {
  for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(a[k] - b[k]), `${k}: ${a[k]} vs ${b[k]}`).toBeLessThanOrEqual(1);
}

/** The page as the canvas shows it. Where it is on screen is the camera's: a panel that folds for room moves it. */
async function pageAsItIs(page: Page) {
  const frame = await rectOf(page.locator("iframe.ed-app"));
  const element = await onScreen(page, ACTIONS);
  return {
    frame: { ...frame, x: 0, y: 0 },
    view: await page
      .frameLocator("iframe.ed-app")
      .locator("html")
      .evaluate(() => [innerWidth, innerHeight, devicePixelRatio]),
    element: { ...element, x: element.x - frame.x, y: element.y - frame.y },
  };
}

test("the page on the canvas is the same at every size, and the size is kept", async ({ page }) => {
  await open(page);
  const was = await pageAsItIs(page);
  const toolbar = await rectOf(page.getByTestId("editor-tools"));
  for (const size of [90, 110, 125, 150, 125]) {
    await pick(page, `${size}%`);
    await expect.poll(async () => (await rectOf(page.getByTestId("editor-tools"))).height / toolbar.height).toBeCloseTo(size / 100, 1);
    await settled(page);
    const now = await pageAsItIs(page);
    expect(now.view).toEqual(was.view);
    near(now.frame, was.frame);
    near(now.element, was.element);
  }
  await page.reload();
  await ready(page);
  await expect(page.locator("html")).toHaveAttribute("data-ui-size", "125");
  expect((await rectOf(page.getByTestId("editor-tools"))).height / toolbar.height).toBeCloseTo(1.25, 1);
});

test("at 125% an element is picked where it is, and resized by the pointer's distance", async ({ page }) => {
  await open(page);
  await pick(page, "125%");
  // The actions row in the middle of the window.
  const at = await onScreen(page, ACTIONS);
  await page.mouse.move(640, 410);
  await page.mouse.wheel(at.x + at.width / 2 - 640, at.y + at.height / 2 - 410);
  await expect.poll(async () => Math.abs((await onScreen(page, ACTIONS)).y + at.height / 2 - 410)).toBeLessThan(2);
  const a = await onScreen(page, `${ACTIONS} > :nth-child(1)`);
  const b = await onScreen(page, `${ACTIONS} > :nth-child(2)`);
  const gap = { x: (a.x + a.width + b.x) / 2, y: a.y + a.height / 2 };
  await page.mouse.move(gap.x, gap.y);
  await page.keyboard.down("Control");
  await page.mouse.move(gap.x, gap.y + 1);
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up("Control");
  await expect(page.getByTestId("editor-sel")).toHaveCount(1);
  // The inspector may ease the camera: wait for it, then the outline is on the element.
  await expect
    .poll(async () => {
      const x = (await onScreen(page, ACTIONS)).x;
      await page.waitForTimeout(150);
      return Math.abs((await onScreen(page, ACTIONS)).x - x);
    })
    .toBeLessThan(0.5);
  await expect.poll(async () => Math.abs((await rectOf(page.getByTestId("editor-sel"))).x - (await onScreen(page, ACTIONS)).x)).toBeLessThanOrEqual(1);
  near(await rectOf(page.getByTestId("editor-sel")), await onScreen(page, ACTIONS));

  const width = (await onScreen(page, ACTIONS)).width;
  const handle = page.locator("[data-testid=editor-resize-edge][data-edge=e]");
  const h = (await handle.boundingBox())!;
  const from = { x: h.x + h.width / 2, y: h.y + h.height / 2 };
  const before = css();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y, { steps: 10 });
  const label = page.getByTestId("editor-resize-label");
  await expect(label).toHaveText(/^W Hug → \d+$/);
  const to = Number((await label.textContent())!.split("→ ")[1]);
  // The canvas is at 100%: 40 px of the pointer are 40 px of the page.
  expect(Math.abs(to - (width + 40)), `${to} vs ${width} + 40`).toBeLessThanOrEqual(1);
  await page.mouse.up();
  await expect.poll(css, { timeout: 15_000 }).toMatch(new RegExp(`width: ${to}px;`));
  expect(css()).not.toBe(before);
});

/** Each control in `box` can be brought into the window whole, and a press at its middle lands on it. */
const unreachable = (box: Locator) =>
  box.evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>("button, select, input, [role^=menuitem]"))
      .filter((el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !el.closest("[inert]"))
      .filter((el) => {
        el.scrollIntoView({ block: "nearest", inline: "nearest" });
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !(r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && hit && (el.contains(hit) || hit.contains(el)));
      })
      .map((el) => el.getAttribute("aria-label") || el.textContent?.trim() || el.outerHTML.slice(0, 80)),
  );

test("at 150% in 1280 by 820 every control is reached, by scrolling", async ({ page }) => {
  await open(page);
  await pick(page, "150%");
  for (const part of ["editor-tools", "editor-rail", "editor-project", "editor-people", "editor-minimap"]) {
    const el = page.getByTestId(part);
    if (await el.isVisible()) expect(await unreachable(el), part).toEqual([]);
  }
  await page.keyboard.press("Control+,");
  expect(await unreachable(page.getByTestId("settings"))).toEqual([]);
  await page.keyboard.press("Escape");
  // A tooltip beside its control, and the canvas's menu at the pointer: both are placed by hand.
  const gear = page.getByTestId("editor-rail").getByRole("button").last();
  await gear.hover();
  const g = await rectOf(gear);
  const t = await rectOf(page.getByTestId("editor-tooltip"));
  expect(Math.abs(t.y + t.height / 2 - (g.y + g.height / 2)), "the tooltip beside its control").toBeLessThan(8);
  expect(t.x - (g.x + g.width)).toBeGreaterThan(0);
  expect(t.x - (g.x + g.width)).toBeLessThan(30);
  await page.mouse.click(640, 300, { button: "right" });
  const context = await rectOf(page.locator("[data-surface=menu]").first());
  expect(Math.abs(context.x - 640), `the menu's left, ${context.x}`).toBeLessThan(20);
  await page.keyboard.press("Escape");
  await page.getByTestId("editor-zoom-pct").click();
  const menu = page.getByRole("menu").first();
  await expect(menu).toBeVisible();
  expect(await unreachable(menu)).toEqual([]);
});

test("in Inspa's window a size is every tab's, and a tab is zoomed once, under the strip", async ({ page }) => {
  test.setTimeout(240_000);
  const project = makeDemoCopy(".e2e-interface-size-home-");
  const launcher = await startLauncher();
  try {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto(launcher.url);
    await openFolder(page, project);
    const tab = tabInFront(page).contentFrame();
    await expect(tab.getByTestId("editor")).toBeVisible({ timeout: 180_000 });
    await tab.getByTestId("editor").press("Control+,");
    await tab.getByTestId("settings").getByRole("group", { name: "Interface size" }).getByRole("button", { name: "150%" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-ui-size", "150");
    const bar = await rectOf(page.locator(".tb-bar"));
    const frame = await rectOf(tabInFront(page));
    expect(Math.abs(frame.y - (bar.y + bar.height))).toBeLessThanOrEqual(1);
    expect(Math.abs(frame.y + frame.height - 820)).toBeLessThanOrEqual(1);
    // The tab's page is as wide as its window: Home's zoom is not added to its own.
    expect(await tab.locator("html").evaluate(() => innerWidth)).toBe(1280);
    expect((await rectOf(tab.getByTestId("editor-project"))).height, "32 px at 150%").toBeCloseTo(48, 0);
  } finally {
    await launcher.close();
    await removeDir(project);
  }
});
