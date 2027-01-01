// Copy, cut and paste on examples/ledgerly: ⌘C and ⌘V on a button make a row of them in the code, one step each and with
// no message to an agent; a pill copied out of the table's list keeps its word on another page; right-click has the same.
import type { ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { designDir, killTree, makeDemoCopy, removeDir, seedWorkspace, startInspa } from "./helpers";

const WORKSPACE = {
  schemaVersion: 2,
  screens: [
    { id: "s1", route: "/invoices", label: "Invoices", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 },
    { id: "s2", route: "/settings", label: "Settings", viewport: "desktop", x: 1400, y: 0, w: 1280, h: 800 },
  ],
  sections: [],
  flows: [],
};

test.setTimeout(120_000);

let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";

test.beforeAll(async () => {
  app = makeDemoCopy(".e2e-copy-paste-");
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

const source = (file: string) => readFileSync(join(designDir(app), file), "utf8").replace(/\r\n/g, "\n");
const INVOICES = "src/billing/InvoicesPage.tsx";
const SETTINGS = "src/settings/SettingsPage.tsx";
const inPage = (page: Page, frame: string) => page.frameLocator(`[data-frame="${frame}"] iframe.ed-app`);

/**
 * Keeps the text of every notice the editor shows, from the next load on. A notice goes after 2.5 s, and on a busy
 * machine the app can take longer than that to show what was pasted: looking for it after that finds nothing.
 */
async function recordNotices(page: Page) {
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const w = window as unknown as { __notices: string[] };
    w.__notices = [];
    let last: string | null = null;
    new MutationObserver(() => {
      const now = document.querySelector('[data-testid="editor-edit-notice"]')?.textContent ?? null;
      if (now !== null && now !== last) w.__notices.push(now);
      last = now;
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
}

/** The editor showed the notice `text`, now or earlier on this page. */
const expectNotice = (page: Page, text: string) =>
  expect.poll(() => page.evaluate(() => (window as unknown as { __notices: string[] }).__notices), { timeout: 10_000 }).toContain(text);

async function open(page: Page) {
  // Nothing may be asked of an agent.
  page.on("request", (r) => expect(r.url()).not.toMatch(/\/api\/edit$/));
  await recordNotices(page);
  await page.setViewportSize({ width: 2400, height: 1000 });
  await page.goto(new URL("/", baseUrl).toString());
  for (const s of ["s1", "s2"]) await expect(page.locator(`[data-frame="${s}"] iframe.ed-app`)).toHaveAttribute("data-loaded", "", { timeout: 60_000 });
  await page.keyboard.press("e");
}

/** Where the middle of `what`, on a page, is in the window. */
async function at(page: Page, frame: string, what: Locator): Promise<[number, number]> {
  const f = await page.locator(`[data-frame="${frame}"] iframe.ed-app`).evaluate((el: HTMLIFrameElement) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, k: r.width / el.offsetWidth };
  });
  const b = await what.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  return [f.x + b.x * f.k, f.y + b.y * f.k];
}

/** Points at `what` on a page until the overlay has it as `name`, then clicks. */
async function pick(page: Page, frame: string, what: Locator, name: string, button: "left" | "right" = "left") {
  await expect(async () => {
    const [x, y] = await at(page, frame, what);
    await page.mouse.move(x + 3, y);
    await page.mouse.move(x, y);
    await expect(page.getByTestId("editor-hover")).toHaveAttribute("data-name", name, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await page.mouse.down({ button });
  await page.mouse.up({ button });
}

const NEW = "            <Button>New invoice</Button>\n";

test("copy and three quick pastes make a row, each its own step; cut takes one out", async ({ page }) => {
  const before = source(INVOICES);
  await open(page);
  const button = inPage(page, "s1").getByRole("button", { name: "New invoice" });
  await pick(page, "s1", button.first(), "Button");
  await page.keyboard.press("ControlOrMeta+c");
  await expectNotice(page, "Copied Button");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ControlOrMeta+v");
  await expect(button).toHaveCount(4, { timeout: 40_000 });
  expect(source(INVOICES)).toBe(before.replace(NEW, NEW.repeat(4)));
  await expect(page.getByTestId("editor-your-edits-count")).toHaveText("3 changes", { timeout: 20_000 });
  // The last one pasted is picked: a cut takes it out, and a paste puts it back where the pick is.
  await expect(page.getByTestId("editor-sel")).toHaveAttribute("data-name", "Button");
  await pick(page, "s1", button.last(), "Button");
  await page.keyboard.press("ControlOrMeta+x");
  await expect(button).toHaveCount(3, { timeout: 20_000 });
  expect(source(INVOICES)).toBe(before.replace(NEW, NEW.repeat(3)));
  await expectNotice(page, "Cut Button");
});

test("right-click: a pill from the table goes on another page, with the word it showed and its import", async ({ page }) => {
  await open(page);
  await pick(page, "s1", inPage(page, "s1").locator(".pill", { hasText: "Overdue" }).first(), "StatusPill", "right");
  await page.getByRole("menuitem", { name: /^Copy/ }).click();
  await expectNotice(page, "Copied StatusPill");
  const label = inPage(page, "s2").getByText("Company name");
  await pick(page, "s2", label, "label", "right");
  await expect(page.getByRole("menuitem")).toHaveText([
    process.platform === "darwin" ? /Copy\s*⌘C/ : /Copy\s*Ctrl\+C/,
    /Cut/,
    /Paste/,
    /Duplicate/,
    /Select layer/,
    /Delete/,
  ]);
  await page.getByRole("menuitem", { name: /^Paste/ }).click();
  const pill = inPage(page, "s2").locator(".pill");
  await expect(pill).toHaveText("Overdue", { timeout: 20_000 });
  await expectNotice(page, "Pasted StatusPill. It keeps the words you copied and won't change with your data.");
  expect(source(SETTINGS)).toContain('import { StatusPill } from "../components/StatusPill.js";\n');
  expect(source(SETTINGS)).toContain('defaultValue="Ledgerly Inc." />\n        </label>\n        <StatusPill status="Overdue" />\n');
  // It is picked, on the page it went to.
  await expect(page.getByTestId("editor-sel")).toHaveAttribute("data-name", "StatusPill");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(pill).toHaveCount(0, { timeout: 20_000 });
});
