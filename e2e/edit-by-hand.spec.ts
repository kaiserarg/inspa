// Edit by hand on examples/ledgerly: the Design tab writes only the picked button's own lines, Your edits lists each
// change and undoes one or all of them, Code marks the changed lines, and comments get a pin, a reply and Send to chat.
import type { ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { designDir, killTree, makeDemoCopy, removeDir, seedWorkspace, startInspa } from "./helpers";

const WORKSPACE = {
  schemaVersion: 2,
  screens: [{ id: "s1", route: "/invoices", label: "Invoices", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 }],
  sections: [],
  flows: [],
};

// Each hand edit is a git checkpoint: a loaded machine takes seconds over one.
test.setTimeout(120_000);

let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  app = makeDemoCopy(".e2e-edit-by-hand-");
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

async function open(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(new URL("/", baseUrl).toString());
  await expect(page.locator(`[data-frame="s1"] iframe.ed-app`)).toHaveAttribute("data-loaded", "", { timeout: 60_000 });
  await expect(page.getByTestId("editor-overlay")).toHaveAttribute("data-boxes", /[1-9]/, { timeout: 30_000 });
}

/** Points at the page's `role` named `text` until the overlay has it as `name`, then clicks. */
async function pick(page: Page, text: string, role: "button" | "heading" = "button", name = "Button") {
  await expect(async () => {
    const k = await page.locator(`[data-frame="s1"] iframe.ed-app`).evaluate((el: HTMLIFrameElement) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, k: r.width / el.offsetWidth };
    });
    const b = await page
      .frameLocator(`[data-frame="s1"] iframe.ed-app`)
      .getByRole(role, { name: text })
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
    await page.mouse.move(700, 800);
    await page.mouse.move(k.x + b.x * k.k, k.y + b.y * k.k);
    await expect(page.getByTestId("editor-hover")).toHaveAttribute("data-name", name, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await page.mouse.down();
  await page.mouse.up();
}

// Git for Windows checks a design out with its own line endings.
const source = (file: string) => readFileSync(join(designDir(app), file), "utf8").replace(/\r\n/g, "\n");
const FILES = ["src/billing/InvoicesPage.tsx", "src/components/Button.css"];

test("edits land on this button only, are listed, and undo one at a time or all at once", async ({ page }) => {
  const before = FILES.map(source);
  await open(page);
  await page.keyboard.press("e");
  const bar = page.getByTestId("editor-your-edits");
  await expect(bar).toHaveCount(0);
  await pick(page, "New invoice");
  await expect(page.getByTestId("editor-inspector-name")).toHaveText("Button");
  await expect(page.getByTestId("editor-applies-all")).toHaveAttribute("aria-checked", "true", { timeout: 15_000 });
  await page.getByTestId("editor-applies-here").click();

  // Two clicks in a row, the second before the first is saved: both land.
  await page.getByTestId("editor-design-corners-full").click();
  await page.getByTestId("editor-design-weight-700").click();
  await expect(page.getByTestId("editor-your-edits-count")).toHaveText("2 changes", { timeout: 30_000 });
  expect(source(FILES[0]!)).toContain('<Button className="button-new-invoice">New invoice</Button>');
  expect(source(FILES[1]!)).toContain(".btn.button-new-invoice {\n  border-radius: var(--radius-pill);\n  font-weight: 700;\n}");
  const radius = (name: string) =>
    page
      .frameLocator(`[data-frame="s1"] iframe.ed-app`)
      .getByRole("button", { name })
      .evaluate((el) => getComputedStyle(el).borderRadius);
  await expect.poll(() => radius("New invoice"), { timeout: 15_000 }).toBe("999px");
  expect(await radius("Export")).not.toBe("999px");

  // Code: the file of the picked use, its changed line marked.
  await page.getByTestId("editor-inspector-tab-code").click();
  await expect(page.locator('[data-testid="editor-code-lines"] [data-add]')).toContainText("button-new-invoice", { timeout: 15_000 });
  await page.getByTestId("editor-inspector-tab-design").click();

  await page.getByTestId("editor-your-edits-count").click();
  const rows = page.getByTestId("editor-your-edit");
  await expect(rows).toHaveText([/Corners.*to Full/, /Weight.*to Bold/]);
  const axe = await new AxeBuilder({ page }).include('[data-testid="editor-your-edits"]').include('[data-testid="editor-inspector"]').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  await page.getByRole("button", { name: "Undo Corners" }).click();
  await expect(page.getByTestId("editor-your-edits-count")).toHaveText("1 change", { timeout: 30_000 });
  expect(source(FILES[1]!)).toContain(".btn.button-new-invoice {\n  font-weight: 700;\n}");
  await page.getByTestId("editor-your-edits-undo-all").click();
  await expect(bar).toHaveCount(0, { timeout: 30_000 });
  expect(FILES.map(source)).toEqual(before);
});

test("the bar goes with Keep, starts again at the next edit, and hands the set to the chat in one message", async ({ page }) => {
  const before = FILES.map(source);
  const bar = page.getByTestId("editor-your-edits");
  const count = page.getByTestId("editor-your-edits-count");
  await open(page);
  // What was changed before this window opened is in History, not here.
  await expect(bar).toHaveCount(0);
  await page.keyboard.press("e");
  await pick(page, "New invoice");
  await page.getByTestId("editor-design-corners-full").click();
  await expect(count).toHaveText("1 change", { timeout: 30_000 });
  await expect(page.getByTestId("editor-your-edits-status")).toHaveText("Saved", { timeout: 30_000 });
  // The first edit starts a design, and the page opens it: what is picked before that is let go.
  await expect(page.getByText("New design", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  const kept = FILES.map(source);
  // It stays with another tool in hand, until it is kept.
  await page.keyboard.press("v");
  await expect(bar).toBeVisible();
  await page.getByTestId("editor-your-edits-keep").click();
  await expect(bar).toHaveCount(0);
  expect(FILES.map(source)).toEqual(kept);

  // The design that just opened can lie partly under a panel: fit it. Clicking what is picked already would go into it: let go first.
  await expect(async () => {
    await page.keyboard.press("Escape");
    await page.keyboard.press("Shift+1");
    await page.keyboard.press("e");
    await pick(page, "New invoice");
    await expect(page.getByTestId("editor-inspector-name")).toHaveText("Button", { timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await page.getByTestId("editor-design-weight-700").click();
  await expect(count).toHaveText("1 change", { timeout: 30_000 });
  await page.reload();
  await expect(count).toHaveText("1 change", { timeout: 60_000 });

  // In the message, and out of it again.
  await page.getByTestId("editor-your-edits-review").click();
  const chip = page.getByTestId("composer-hand-edits");
  await expect(chip).toContainText("1 edit by hand");
  await expect(bar).toHaveCount(0);
  await expect(page.getByTestId("composer-input")).toHaveValue("Check my edits and fix anything that looks off.");
  await page.getByTestId("composer-hand-edits-x").click();
  await expect(page.getByTestId("composer-input")).toHaveValue("");
  await expect(bar).toBeVisible();

  // Undo all takes back this set only: what was kept stays.
  await page.getByTestId("editor-your-edits-undo-all").click();
  await expect(bar).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => FILES.map(source)).toEqual(kept);

  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => FILES.map(source), { timeout: 30_000 }).toEqual(before);
});

test("an edit Inspa can't write starts no agent: it waits in the bar and goes with the set", async ({ page }) => {
  const edits: Array<{ prompt: string }> = [];
  await page.route("**/api/edit", async (route) => {
    edits.push(route.request().postDataJSON() as { prompt: string });
    await route.abort();
  });
  await page.route(/\/api\/(style|tailwind)-edit$/, (route) => route.fulfill({ status: 422, json: { error: "No rule", reason: "no-rule" } }));
  await open(page);
  await page.keyboard.press("e");
  await pick(page, "New invoice");
  await page.getByTestId("editor-design-corners-full").click();
  await expect(page.getByTestId("editor-your-edits-status")).toHaveText("1 needs the chat", { timeout: 30_000 });
  await page.getByTestId("editor-design-weight-700").click();
  await expect(page.getByTestId("editor-your-edits-count")).toHaveText("2 changes", { timeout: 30_000 });
  await expect(page.getByTestId("editor-your-edits-keep")).toHaveCount(0);
  await page.getByTestId("editor-your-edits-count").click();
  await expect(page.getByTestId("editor-your-edit")).toHaveText([/Corners.*Needs the chat/, /Weight.*Needs the chat/]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.getByTestId("editor-your-edits-count")).toHaveText("1 change");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(page.getByTestId("editor-your-edits-count")).toHaveText("2 changes");
  expect(edits).toEqual([]);

  await page.getByTestId("editor-your-edits-review").click();
  await expect(page.getByTestId("composer-input")).toHaveValue("Make these edits.");
  await page.getByTestId("composer-input").press("Enter");
  await expect.poll(() => edits.length, { timeout: 30_000 }).toBe(1);
  expect(edits[0]!.prompt).toMatch(/^Make these edits\.[^]*not in the code yet[^]*Corners[^]*Weight/);
  await expect(page.getByTestId("editor-your-edits")).toHaveCount(0);
  await expect(page.getByTestId("composer-hand-edits")).toHaveCount(0);
});

test("a hand edit changes the component, or with Instance picked this one alone, which then keeps its value", async ({ page }) => {
  const header = ["src/layout/PageHeader.tsx", "src/layout/PageHeader.css", "src/billing/InvoicesPage.tsx"];
  const before = header.map(source);
  await open(page);
  await page.keyboard.press("e");
  await pick(page, "Invoices", "heading", "h1"); // the heading PageHeader draws
  await expect(page.getByTestId("editor-applies-note")).toHaveText("Changes Page header in all 4 places, on 4 pages.", { timeout: 15_000 });
  await expect(page.getByTestId("editor-applies-all")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("editor-design-weight-700").click();
  // Nothing is asked, and nothing says the page is on its way: it shows the change already.
  await expect(page.getByTestId("editor-your-edits-count")).toHaveText("1 change", { timeout: 30_000 });
  await expect(page.getByTestId("editor-reach")).toHaveCount(0);
  await expect(page.getByTestId("editor-frame-coming")).toHaveCount(0);
  await expect.poll(() => source(header[1]!), { timeout: 15_000 }).toContain("font-weight: 700;");
  expect(source(header[2]!)).toBe(before[2]);
  const css = source(header[1]!);

  await page.getByTestId("editor-applies-here").click();
  await expect(page.getByTestId("editor-applies-note")).toHaveText("Changes only this Page header.");
  await page.getByTestId("editor-design-weight-500").click();
  await expect(page.getByTestId("editor-your-edits-count")).toHaveText("2 changes", { timeout: 30_000 });
  await expect.poll(() => source(header[2]!), { timeout: 15_000 }).not.toBe(before[2]);
  expect(source(header[1]!)).toBe(css);
  await expect(page.getByTestId("editor-own")).toContainText("Has its own weight.", { timeout: 15_000 });
  await expect(page.getByTestId("editor-own-font-weight")).toBeVisible();
  await page.getByTestId("editor-own-reset").click();
  await expect.poll(() => source(header[2]!), { timeout: 15_000 }).toBe(before[2]);
  await expect(page.getByTestId("editor-own")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("editor-your-edits-count")).toHaveText("3 changes", { timeout: 30_000 });
  await page.getByTestId("editor-your-edits-undo-all").click();
  await expect(page.getByTestId("editor-your-edits")).toHaveCount(0, { timeout: 30_000 });
  expect(header.map(source)).toEqual(before);
});

test("a comment is pinned, answered, sent to the chat once, and resolved", async ({ page }) => {
  await open(page);
  await page.getByTestId("composer-input").fill("Before that:");
  await page.getByTestId("composer-tool-comment").click();
  await pick(page, "New invoice");
  await expect(page.getByTestId("comment-inline")).toContainText("On Button");
  await page.keyboard.type("Too loud");
  await page.getByTestId("comment-inline-post").click();
  await expect(page.getByTestId("comment-pin")).toHaveCount(1);
  await page.getByTestId("comment-pin").click();
  const reply = page.getByTestId("comment-thread").getByRole("textbox", { name: "Reply" });
  await reply.fill("Fine by me");
  await reply.press("Enter");
  await expect(page.getByTestId("comments-reply")).toContainText("Fine by me");

  // What was typed stays; the comment and its reply follow it.
  await page.getByTestId("comments-send").click();
  await expect(page.getByTestId("composer-input")).toHaveValue(/^Before that:\s+Comment on Invoices, Button \(src\/.*\): Too loud\n.*Fine by me$/);
  await expect(page.getByTestId("comments-send")).toHaveCount(0);
  await page.getByTestId("thread-resolve").click();
  await expect(page.getByTestId("comments-resolved")).toHaveText(/1/);
  await expect(page.getByTestId("comment-pin")).toHaveCount(0);
});

test("a comment that saves slowly leaves the next one's words alone", async ({ page }) => {
  await open(page);
  let save = () => {};
  const held = new Promise<void>((r) => (save = r));
  await page.route("**/api/session/notes", async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  await page.getByTestId("composer-tool-comment").click();
  await pick(page, "New invoice");
  await page.getByTestId("comment-inline").getByRole("textbox").fill("First");
  await page.getByTestId("comment-inline-post").click();
  await pick(page, "Invoices", "heading", "h1");
  const field = page.getByTestId("comment-inline").getByRole("textbox");
  await field.fill("Second");
  save();
  await expect(page.getByTestId("comment-pin")).toHaveCount(1);
  await expect(field).toHaveValue("Second");
});

test("a sum in a number field is worked out and is one step of Undo; one that can't be read stays, marked", async ({ page }) => {
  const before = FILES.map(source);
  await open(page);
  await page.keyboard.press("e");
  await pick(page, "New invoice");
  await page.getByTestId("editor-applies-here").click();
  const field = page.getByTestId("editor-field-size");
  const input = field.locator("input");
  const wrong = page.getByTestId("editor-field-size-wrong");
  const count = page.getByTestId("editor-your-edits-count");
  await expect(input).toHaveValue(/./, { timeout: 15_000 });
  const size = () =>
    page
      .frameLocator(`[data-frame="s1"] iframe.ed-app`)
      .getByRole("button", { name: "New invoice" })
      .evaluate((el) => getComputedStyle(el).fontSize);
  const was = await size();

  // Half a sum stays in the field, and neither the page nor the code changes.
  await input.fill("24+");
  await input.press("Enter");
  await expect(wrong).toBeVisible();
  await expect(input).toHaveValue("24+");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect.poll(size).toBe(was);
  expect(FILES.map(source)).toEqual(before);
  await input.press("Escape");
  await expect(wrong).toHaveCount(0);

  await input.fill("24+8");
  await input.press("Enter");
  await expect(count).toHaveText("1 change", { timeout: 30_000 });
  await expect.poll(() => source(FILES[1]!), { timeout: 30_000 }).toContain("font-size: 32px;");
  await expect.poll(size, { timeout: 15_000 }).toBe("32px");
  await expect(page.getByTestId("editor-your-edits-status")).toHaveText("Saved", { timeout: 30_000 });

  // From the value there.
  await input.fill("/2");
  await input.press("Enter");
  await expect.poll(() => source(FILES[1]!), { timeout: 30_000 }).toContain("font-size: 16px;");
  await expect(page.getByTestId("editor-your-edits-status")).toHaveText("Saved", { timeout: 30_000 });

  // One sum, one step: one Undo takes back the last sum and leaves the first.
  await input.blur();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(FILES[1]!), { timeout: 30_000 }).toContain("font-size: 32px;");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => FILES.map(source), { timeout: 30_000 }).toEqual(before);
});

test("the menu of sizes and themes opens inside the window, from a chip at its bottom edge", async ({ page }) => {
  await open(page);
  await page.keyboard.press("e");
  await pick(page, "Invoices", "heading", "h1");
  const more = page.getByTestId("editor-design-more");
  await more.locator("summary").first().click();
  const chip = page.getByTestId("editor-inspector-scope");
  await chip.evaluate((el) => el.scrollIntoView({ block: "end" }));
  await chip.click();
  const menu = page.getByTestId("editor-inspector-scope-menu");
  await expect(menu).toBeVisible();
  for (const row of await menu.getByRole("menuitemradio").all()) await expect(row).toBeInViewport({ ratio: 1 });
  const [m, c] = [(await menu.boundingBox())!, (await chip.boundingBox())!];
  expect(m.y + m.height).toBeLessThanOrEqual(c.y);
  await menu.getByTestId("editor-scope-theme-both").click();
  await expect(menu).toHaveCount(0);
  await expect(chip).toHaveText("all sizes · light + dark");
});
