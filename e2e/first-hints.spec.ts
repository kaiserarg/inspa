// Playwright project `first-hints` (derived from this file, see e2e/projects.mjs): the two hints a new person gets, over
// two starts of examples/ledgerly. The first goes with the first change by hand, the second is closed by keyboard, and
// neither comes back until Help is asked for them. Both wait while the note about the open page is above the chat box.
import type { ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { designDir, killTree, makeDemoCopy, removeDir, seedWorkspace, startInspa } from "./helpers";

const WORKSPACE = {
  schemaVersion: 2,
  screens: [{ id: "s1", route: "/invoices", label: "Invoices", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 }],
  sections: [],
  flows: [],
};

let app = "";
let config = "";
let inspa: ChildProcess | undefined;

test.beforeAll(() => {
  config = mkdtempSync(join(tmpdir(), "inspa-e2e-hints-"));
  app = makeDemoCopy(".e2e-first-hints-");
  seedWorkspace(app, WORKSPACE);
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
  if (config) await removeDir(config);
});

async function start(page: Page): Promise<string> {
  const started = await startInspa(app, { INSPA_KEEP_VIEW: "1", INSPA_CONFIG_DIR: config });
  inspa = started.child;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(started.url);
  await expect(page.locator('[data-frame="s1"] iframe.ed-app')).toHaveAttribute("data-loaded", "", { timeout: 60_000 });
  await expect(page.getByTestId("editor-overlay")).toHaveAttribute("data-boxes", /[1-9]/, { timeout: 30_000 });
  return new URL(started.url).origin;
}

/** The middle of the page's heading, on the screen. */
async function heading(page: Page) {
  const k = await page.locator('[data-frame="s1"] iframe.ed-app').evaluate((el: HTMLIFrameElement) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, k: r.width / el.offsetWidth };
  });
  const b = await page
    .frameLocator('[data-frame="s1"] iframe.ed-app')
    .getByRole("heading", { name: "Invoices" })
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
  return { x: k.x + b.x * k.k, y: k.y + b.y * k.k };
}

const overlaps = async (page: Page, a: string, b: string) => {
  const [p, q] = [(await page.locator(a).boundingBox())!, (await page.locator(b).boundingBox())!];
  return p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
};

test("each hint goes when its thing is done or it is closed, stays gone on the next start, and Help brings them back", async ({ page }) => {
  test.setTimeout(240_000);
  const edit = page.getByTestId("editor-hint-edit");
  const chat = page.getByTestId("editor-hint-chat");
  const first = await start(page);

  await expect(edit).toContainText("Choose Edit, then double-click any words on a page to change them");
  // One at a time, beside the tools and clear of the page.
  await expect(chat).toHaveCount(0);
  expect(await overlaps(page, '[data-testid="editor-hint-edit"]', '[data-frame="s1"]')).toBe(false);
  expect(await overlaps(page, '[data-testid="editor-hint-edit"]', '[data-testid="composer-tools"]')).toBe(false);
  const axe = await new AxeBuilder({ page }).include('[data-testid="editor-hint-edit"]').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  // The first change by hand: take Edit and double-click the words, as the hint says.
  await page.keyboard.press("e");
  await expect(edit).toHaveText("Double-click any words on a page to change them");
  const at = await heading(page);
  const editable = page.frameLocator('[data-frame="s1"] iframe.ed-app').locator("[contenteditable]");
  await expect(async () => {
    await page.mouse.dblclick(at.x, at.y);
    await expect(editable).toHaveCount(1, { timeout: 3000 });
  }).toPass({ timeout: 30_000 });
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Bills");
  await page.keyboard.press("Enter");
  await expect.poll(() => readFileSync(join(designDir(app), "src/billing/InvoicesPage.tsx"), "utf8"), { timeout: 30_000 }).toContain("Bills");
  await expect(edit).toHaveCount(0, { timeout: 30_000 });

  // Then the message box's, closed by keyboard.
  await expect(chat).toBeVisible();
  const close = chat.getByRole("button", { name: "Close this hint" });
  await close.focus();
  await page.keyboard.press("Enter");
  await expect(chat).toHaveCount(0);
  await expect(page.getByTestId("composer").locator("textarea")).toBeFocused();

  // The server has it before this start ends.
  await expect
    .poll(async () => {
      const kept = (await (await page.request.get(`${first}/api/view-state`)).json()) as { person: { values: Record<string, string> } | null };
      return kept.person?.values["inspa.editor.hints"];
    })
    .toBe("edit,chat");
  await killTree(inspa!);

  const second = await start(page);
  expect(second).not.toBe(first);
  await expect(page.getByTestId("composer")).toBeVisible();
  await expect(edit).toHaveCount(0);
  await expect(chat).toHaveCount(0);

  await page.getByTestId("rail-settings").click();
  await page.getByTestId("editor-menu-help").click();
  await page.getByTestId("help-hints").press("Enter");
  await expect(edit).toBeVisible();
  await expect(chat).toHaveCount(0);
  // Escape from inside a hint closes it, and the next one takes its turn.
  await edit.getByRole("button", { name: "Close this hint" }).focus();
  await page.keyboard.press("Escape");
  await expect(edit).toHaveCount(0);
  await expect(chat).toBeVisible();
});

test("the note about the open page goes first: the hints wait until it is closed or the page is left", async ({ page }) => {
  test.setTimeout(180_000);
  // A new person again.
  if (inspa) await killTree(inspa);
  await removeDir(config);
  config = mkdtempSync(join(tmpdir(), "inspa-e2e-hints-"));
  await start(page);
  const edit = page.getByTestId("editor-hint-edit");
  const chat = page.getByTestId("editor-hint-chat");
  const note = page.getByTestId("chat-about");
  const box = page.getByTestId("composer").locator("textarea");
  const expand = () => page.locator('[data-frame="s1"]').getByTestId("editor-frame-expand").click();
  const leave = () => page.getByTestId("open-page-back").click();
  const closeNote = async () => {
    const was = await box.boundingBox();
    await page.getByTestId("chat-about-close").focus();
    await page.keyboard.press("Enter");
    await expect(note).toHaveCount(0);
    await expect(box).toBeFocused();
    // The message box stays where it was.
    expect((await box.boundingBox())!.y).toBe(was!.y);
  };

  await expect(edit).toBeVisible();
  await expand();
  await expect(note).toBeVisible();
  await expect(edit).toHaveCount(0);
  await expect(chat).toHaveCount(0);
  await leave();
  await expect(edit).toBeVisible();
  await expand();
  await expect(edit).toHaveCount(0);
  await closeNote();
  await expect(edit).toBeVisible();

  // The message box's hint, in the note's place.
  await edit.getByRole("button", { name: "Close this hint" }).click();
  await expect(chat).toBeVisible();
  await leave();
  await expand();
  await expect(note).toBeVisible();
  await expect(chat).toHaveCount(0);
  await leave();
  await expect(chat).toBeVisible();
  await expand();
  await expect(chat).toHaveCount(0);
  await closeNote();
  await expect(chat).toBeVisible();
});
