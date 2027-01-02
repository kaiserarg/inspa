// Focus mode's own chrome, on examples/ledgerly: the Focus button on a screen's name line opens it alone; the way back sits
// in the bar with the size; Your edits, the size and the tools share one middle; drawings and spread brackets are out of the
// way, and a screen drawn on the canvas opens alone too.
import type { ChildProcess } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { killTree, makeDemoCopy, removeDir, seedWorkspace, startInspa } from "./helpers";

const screen = (id: string, route: string, label: string, x: number) => ({ id, route, label, viewport: "desktop", x, y: 0, w: 1280, h: 800 });

let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  app = makeDemoCopy(".e2e-focus-mode-");
  seedWorkspace(app, { schemaVersion: 2, screens: [screen("s1", "/dashboard", "Dashboard", 0), screen("s2", "/invoices", "Invoices", 1440)] });
  const started = await startInspa(app);
  inspa = started.child;
  baseUrl = started.url;
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
});

// Two desktop screens open at a fit below 40%, so a page is a picture here until it is opened or picked.
const bar = (page: Page) => page.getByTestId("open-page-bar");
const drawings = (page: Page) => page.locator('[data-testid="editor-draw-layer"] [data-layer]:visible');
/** The first fit of the pages is over: until then a drag's two ends are at two zooms. */
const canvasStill = async (page: Page) => {
  const world = page.getByTestId("editor-world");
  await expect(page.getByTestId("editor-canvas")).toHaveAttribute("data-placed", "");
  let was = "";
  await expect(async () => {
    const now = (await world.getAttribute("style")) ?? "";
    const still = now === was;
    was = now;
    expect(still).toBe(true);
  }).toPass({ intervals: [300], timeout: 15_000 });
};
const drag = async (page: Page, from: [number, number], to: [number, number]) => {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
};

test("a page, and a screen drawn on the canvas, open alone from their name line", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(baseUrl);
  const invoices = page.locator('[data-frame="s2"]');
  await expect(invoices.getByTestId("editor-snapshot")).toBeVisible({ timeout: 60_000 });

  await canvasStill(page);

  // A drawn screen with a box on it, under the pages.
  const canvas = (await page.getByTestId("editor-canvas").boundingBox())!;
  const y = canvas.y + canvas.height - 260;
  await page.getByTestId("composer-tool-draw").click();
  await page.keyboard.press("f");
  await drag(page, [700, y], [900, y + 120]);
  await page.keyboard.press("r");
  await drag(page, [730, y + 30], [800, y + 80]);
  await page.keyboard.press("v");
  await expect(drawings(page)).toHaveCount(2);

  await invoices.getByTestId("editor-frame-expand").click();
  await expect(invoices).toHaveAttribute("data-focused", "");
  await expect(bar(page).getByTestId("open-page-back")).toBeVisible();
  await expect(page.getByTestId("chat-about")).toContainText("While Invoices is expanded, the chat only edits this page.");
  await expect(page.getByTestId("chat-empty")).not.toContainText("Invoices");
  await expect(drawings(page)).toHaveCount(0);

  // Shift+1 fits the open page, not the canvas it is on.
  const world = page.getByTestId("editor-world");
  await canvasStill(page);
  const alone = await world.getAttribute("style");
  await page.getByTestId("editor-canvas").focus();
  await page.keyboard.press("ControlOrMeta+-");
  await expect(world).not.toHaveAttribute("style", alone!);
  await canvasStill(page);
  await page.keyboard.press("Shift+1");
  await expect(world).toHaveAttribute("style", alone!);

  const middle = async (id: string) => {
    const b = (await page.getByTestId(id).boundingBox())!;
    return b.x + b.width / 2;
  };
  await expect
    .poll(async () => {
      const at = [await middle("open-page-bar"), await middle("composer-tools")];
      return Math.max(...at) - Math.min(...at);
    })
    .toBeLessThan(1);

  await page.getByTestId("open-page-back").click();
  await expect(bar(page)).toHaveCount(0);
  await expect(drawings(page)).toHaveCount(2);

  await page.locator("[data-sketch]").getByTestId("editor-frame-expand").click();
  await expect(bar(page)).toBeVisible();
  await expect(invoices.locator(".ed-frame")).toBeHidden();
  await expect(drawings(page)).toHaveCount(2);
  await expect(page.getByTestId("chat-about")).toContainText("While New screen is expanded, the chat only edits this screen.");
  // Picking what is on it keeps it open; Esc lets go of that, then goes back to every page.
  const box = (await page.locator('[data-sketch] [data-kind="rect"]').boundingBox())!;
  await page.mouse.click(box.x + 1, box.y + box.height / 2);
  await expect(page.getByTestId("editor-draw-handles")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("editor-draw-handles")).toHaveCount(0);
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar(page)).toHaveCount(0);
});

test("a drawn screen changed by chat while open alone: the new one opens in its place", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(baseUrl);
  await expect(page.locator('[data-frame="s2"]').getByTestId("editor-snapshot")).toBeVisible({ timeout: 60_000 });
  await canvasStill(page);
  // The first test's drawn screen, or a new one when this runs by itself.
  const sketch = page.locator("[data-sketch]");
  if (!(await sketch.count())) {
    const canvas = (await page.getByTestId("editor-canvas").boundingBox())!;
    const y = canvas.y + canvas.height - 260;
    await page.getByTestId("composer-tool-draw").click();
    await page.keyboard.press("f");
    await drag(page, [700, y], [900, y + 120]);
    await page.keyboard.press("v");
  }
  await expect(sketch).toHaveCount(1);
  const from = await sketch.getAttribute("data-layer");
  await sketch.getByTestId("editor-frame-expand").click();
  await expect(bar(page)).toBeVisible();
  await page.getByTestId("composer-input").click();
  await page.keyboard.type("Change this drawing");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Made a new drawing next to yours")).toBeVisible({ timeout: 20_000 });
  await expect(sketch).toHaveCount(2);
  await expect(bar(page)).toBeVisible();
  await expect(page.locator(`[data-layer="${from}"]`)).toBeHidden();
  await expect(page.locator(`[data-sketch]:not([data-layer="${from}"])`)).toBeVisible();
});

test("the spread bracket is hidden while one of its states is open alone", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(baseUrl);
  const invoices = page.locator('[data-frame="s2"]');
  await expect(invoices.getByTestId("editor-snapshot")).toBeVisible({ timeout: 60_000 });
  await invoices.locator(".v-fh > b").click();
  const bracket = page.getByTestId("editor-spread");
  await expect(async () => {
    if (!(await bracket.count())) await page.keyboard.press("Shift+S");
    await expect(bracket).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await invoices.getByTestId("editor-frame-expand").click();
  await expect(bar(page)).toBeVisible();
  await expect(bracket).toBeHidden();
  await page.getByTestId("open-page-back").click();
  await expect(bracket).toBeVisible();
});

test("the outlines of a card taller than the page stop at the page's edge", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(baseUrl);
  const invoices = page.locator('[data-frame="s2"]');
  await expect(invoices.getByTestId("editor-snapshot")).toBeVisible({ timeout: 60_000 });
  await canvasStill(page);
  await invoices.getByTestId("editor-frame-expand").click();
  await expect(bar(page)).toBeVisible();
  await page.getByTestId("open-page-size").click();
  await page.getByLabel(/height/i).fill("300");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await canvasStill(page);
  await page.getByTestId("composer-tool-edit").click();

  const table = invoices.frameLocator("iframe").locator("table").first();
  await expect(table).toBeVisible();
  const app = (await invoices.locator("iframe").boundingBox())!;
  const bottom = app.y + app.height;
  const card = (await table.boundingBox())!;
  expect(card.y + card.height).toBeGreaterThan(bottom + 20);
  await expect(page.getByTestId("editor-overlay")).toHaveAttribute("data-boxes", /[1-9]/, { timeout: 30_000 });
  // The table's own left edge: the pointer is on the whole table there, not on a cell.
  await page.mouse.move(card.x + 0.3, card.y + 60);
  const edge = async (id: string) => {
    const b = (await page.getByTestId(id).boundingBox())!;
    return b.y + b.height;
  };
  await expect(page.getByTestId("editor-hover")).toHaveAttribute("data-name", "InvoiceTable");
  expect(Math.abs((await edge("editor-hover")) - bottom)).toBeLessThan(1);
  // The same when it is picked: up from a heading to the table.
  await page.mouse.click(card.x + 4, card.y + 4);
  const ring = page.getByTestId("editor-sel");
  await expect(ring).toHaveAttribute("data-name", "th");
  for (const name of ["tr", "thead", "InvoiceTable"]) {
    await page.keyboard.press("Shift+Enter");
    await expect(ring).toHaveAttribute("data-name", name);
  }
  await expect.poll(async () => Math.abs((await edge("editor-sel")) - bottom)).toBeLessThan(1);
});

test("dragging a page to another size makes it Custom, and Desktop stays 1280 × 800", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(baseUrl);
  const dashboard = page.locator('[data-frame="s1"]');
  await expect(dashboard.getByTestId("editor-snapshot")).toBeVisible({ timeout: 60_000 });
  await canvasStill(page);
  const width = () => dashboard.evaluate((el) => Number.parseFloat(el.style.width));
  const height = () => dashboard.evaluate((el) => Number.parseFloat(el.style.height));
  const size = page.getByTestId("open-page-size");
  const desktop = page.getByTestId("open-page-size-menu").getByRole("menuitemradio", { name: "Desktop 1280 × 800" });
  await dashboard.getByTestId("editor-frame-expand").click();
  await expect(size).toHaveText("Desktop1280 × 800");
  await canvasStill(page);

  const edge = (await dashboard.getByTestId("editor-frame-edge-bottom").boundingBox())!;
  const at: [number, number] = [edge.x + edge.width / 2, edge.y + edge.height / 2];
  await drag(page, at, [at[0], at[1] - 90]);
  await expect.poll(height).toBeLessThan(760);
  await expect(size).toHaveText(/^Custom1280 × \d+$/);
  const side = (await dashboard.getByTestId("editor-frame-edge-right").boundingBox())!;
  const from: [number, number] = [side.x + side.width / 2, side.y + side.height / 2];
  await drag(page, from, [from[0] - 90, from[1]]);
  await expect.poll(width).toBeLessThan(1230);
  await expect(size).toHaveText(/^Custom\d+ × \d+$/);

  await size.click();
  await expect(desktop).toHaveAttribute("aria-checked", "false");
  if (process.env.INSPA_SHOTS) await page.screenshot({ path: `${process.env.INSPA_SHOTS}/custom-size.png` });
  await desktop.click();
  await expect(size).toHaveText("Desktop1280 × 800");
  await expect.poll(width).toBe(1280);
  await expect.poll(height).toBe(800);
});
