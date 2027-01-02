// Playwright project `chat`: Chat, the left panel's first part, on the demo with the fake agent (held by
// INSPA_FAKE_HOLD_FILE, made to fail by INSPA_FAKE_FAIL_FILE). What you say, the steps, the answer and what changed are
// messages of a chat that a reload keeps; what the agent asks waits on a card there; a page's versions are drawn on the
// canvas and one is kept. Messages are typed in the composer.
import type { ChildProcess } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { fakeHold, type FakeHold } from "./fake-hold";
import { designDir, killTree, makeDemoCopy, removeDir, seedWorkspace, startInspa } from "./helpers";

const REL = "src/billing/InvoiceTable.tsx";
const GIT_WORDS = /\b(merge|branch|commit|ref|pull|push|PR)\b/i;
let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";
let hold: FakeHold | undefined;
let failFile = "";

test.describe.configure({ mode: "default" });
test.use({ actionTimeout: 20_000 });

test.beforeAll(async () => {
  test.setTimeout(120_000);
  app = makeDemoCopy(".e2e-chat-");
  seedWorkspace(app);
  hold = fakeHold(app);
  hold.release();
  failFile = join(tmpdir(), `${basename(app)}.fake-fail`);
  rmSync(failFile, { force: true });
  const started = await startInspa(app, { ...hold.env, INSPA_FAKE_FAIL_FILE: failFile });
  inspa = started.child;
  baseUrl = started.url;
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  hold?.remove();
  if (failFile) rmSync(failFile, { force: true });
  if (app) await removeDir(app);
});

test.beforeEach(async ({ page }) => {
  test.setTimeout(180_000);
  hold!.release();
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
});

async function open(page: Page) {
  await page.goto(new URL("/", baseUrl).toString());
  await expect(page.getByTestId("editor")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 30_000 });
}

const entry = (page: Page, said: string) => page.getByTestId("chat-entry").filter({ has: page.getByTestId("chat-said").getByText(said, { exact: true }) });

/** Picks the Invoices table's Status header, so the message is about it. */
async function pickHeader(page: Page) {
  const frame = page.locator("iframe.ed-app").first();
  const live = (timeout: number) => expect(frame).toHaveAttribute("data-loaded", "", { timeout });
  // The tests before put more pages on the canvas: with all of them in view they are only pictures (under 40%).
  await live(4000).catch(async () => {
    await page
      .getByTestId("editor-frame-header")
      .first()
      .click({ position: { x: 24, y: 10 } });
    await page.keyboard.press("e"); // opens the panel at the right, which the zoom then keeps clear of
    await expect(page.getByTestId("editor-inspector")).toBeVisible();
    await page.keyboard.press("Shift+Digit2");
    await live(60_000);
  });
  const th = frame.contentFrame().locator("th", { hasText: "Status" }).first();
  await expect(th).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("editor-overlay")).toHaveAttribute("data-boxes", /[1-9]/, { timeout: 30_000 });
  await expect(async () => {
    await page.keyboard.press("e");
    await th.click({ modifiers: ["ControlOrMeta"], timeout: 5000 });
    await expect(page.getByTestId("editor-sel")).toHaveAttribute("data-name", "th", { timeout: 3000 });
  }).toPass({ timeout: 40_000 });
}

async function say(page: Page, text: string) {
  await page.getByTestId("composer-input").click();
  await page.getByTestId("composer-input").fill(text);
  await page.keyboard.press("Enter");
}

test("a new chat: the controls fit one line, a message shows its steps, answer and change, and a reload keeps it", async ({ page }) => {
  await expect(page.getByTestId("chat-title")).toHaveText("New chat");
  await expect(page.getByTestId("chat-suggestion").first()).toBeVisible();
  // The +, the model, the mode and Send, on one line.
  const tops = await page
    .locator(".ed-comp .v-cctl > :is(button, .ed-anchor)")
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => Math.round(r.top + r.height / 2)));
  expect(tops.length).toBeGreaterThanOrEqual(3);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);

  hold!.hold();
  await pickHeader(page);
  const picked = await page.getByTestId("composer-target").innerText();
  await say(page, "Make this louder");
  const e = entry(page, "Make this louder");
  await expect(e).toHaveAttribute("data-status", "working", { timeout: 5000 });
  await expect(e.getByTestId("chat-work")).toHaveCount(1);
  await expect(e.getByTestId("work-words")).not.toBeEmpty();
  await expect(e.getByTestId("chat-about")).toHaveText(`${picked} on Home`);
  // The chat gets its name once the first change has made the design, which takes a while on a busy machine.
  await expect(page.getByTestId("chat-title")).toHaveText("Make this louder", { timeout: 60_000 });
  await expect(page.getByTestId("composer-stop")).toBeVisible();
  await expect(page.getByTestId("agent-tag").first()).toContainText("editing this page", { timeout: 30_000 });
  // A reload finds it still working, and follows it to the end.
  await open(page);
  await expect(e).toHaveAttribute("data-status", "working", { timeout: 15_000 });
  hold!.release();
  await expect(e.getByTestId("chat-view")).toHaveCount(1, { timeout: 90_000 });
  await expect(page.getByTestId("composer-stop")).toHaveCount(0);
  await open(page);
  await expect(e.getByTestId("chat-changes")).toBeVisible({ timeout: 15_000 });
  expect(await page.getByTestId("rail-panel").innerText()).not.toMatch(GIT_WORDS);

  // Undo takes it back, and the chat says so.
  await e.getByTestId("chat-undo").click();
  await expect(e.getByTestId("chat-changes")).toContainText("Undone", { timeout: 15_000 });
  const axe = await new AxeBuilder({ page }).include('[data-testid="rail-panel"]').analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
});

test("the progress line opens what it thought and changed so far, and folds when it is done", async ({ page }) => {
  hold!.hold();
  await pickHeader(page);
  await say(page, "Calmer think: The header is in the table");
  const e = entry(page, "Calmer think: The header is in the table");
  const frame = e.getByTestId("chat-history");
  await expect(frame).toContainText("The header is in the table", { timeout: 30_000 });
  // Closed, it stays closed after a reload.
  await e.getByTestId("chat-progress").click();
  await expect(frame).toHaveCount(0);
  await open(page);
  await expect(e.getByTestId("chat-progress")).toHaveAttribute("aria-expanded", "false", { timeout: 15_000 });
  await e.getByTestId("chat-progress").click();
  await expect(frame).toBeVisible();
  hold!.release();
  await expect(e.getByTestId("chat-did")).toHaveText(/^Worked for \d/, { timeout: 90_000 });
  await expect(frame).toHaveCount(0);
  await e.getByTestId("chat-did").click();
  await e.getByTestId("chat-code").first().click();
  await expect(e.getByTestId("chat-code-lines").locator('[data-kind="add"]').first()).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('.ed-pg[data-open="true"]').analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
});

test("+ starts another chat; the list finds one by its words and opens it", async ({ page }) => {
  const ask = async (said: string) => {
    await page.getByTestId("chat-new").click();
    await expect(page.getByTestId("chat-title")).toHaveText("New chat");
    await say(page, said);
    // Sent: words that stay in the box, or go from it unsent, never show here.
    await expect(entry(page, said)).toBeVisible({ timeout: 15_000 });
  };
  // Both chats are its own, so that a second try, which starts with none, has them too.
  await ask("Wider totals");
  await expect(entry(page, "Wider totals")).toHaveAttribute("data-status", /landed|done/, { timeout: 90_000 });
  await open(page);
  await ask("Tidy the settings page");
  await expect(entry(page, "Tidy the settings page").getByTestId("chat-changes")).toBeVisible({ timeout: 90_000 });
  await page.getByTestId("chat-list-open").click();
  const rows = page.getByTestId("chat-row");
  await expect(rows.filter({ hasText: "Wider totals" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Tidy the settings page" })).toHaveCount(1);
  await page.getByTestId("chat-search").fill("totals");
  await expect(rows).toHaveCount(1);
  await rows.click();
  await expect(page.getByTestId("chat-title")).toHaveText("Wider totals");
  await expect(entry(page, "Wider totals")).toBeVisible();
});

test("Stop ends the message; one sent meanwhile waits its turn and can be cancelled; Resume runs it again", async ({ page }) => {
  hold!.hold();
  await say(page, "Quieter header");
  const first = entry(page, "Quieter header");
  await expect(first).toHaveAttribute("data-status", "working", { timeout: 10_000 });
  await say(page, "Then the footer");
  const second = entry(page, "Then the footer");
  await expect(second).toHaveAttribute("data-status", "queued");
  await second.getByTestId("run-cancel").click();
  await expect(second).toHaveCount(0);
  await page.getByTestId("composer-stop").click();
  await expect(first).toHaveAttribute("data-status", "stopped", { timeout: 30_000 });
  await expect(first).toContainText("Stopped. Nothing changed.");
  hold!.release();
  await first.getByTestId("run-resume").click();
  await expect(entry(page, "Quieter header").last().getByTestId("chat-changes")).toBeVisible({ timeout: 90_000 });
});

test("a message in a new chat runs beside the first and stays in its own chat", async ({ page }) => {
  hold!.hold();
  await say(page, "Lighter sidebar");
  await expect(entry(page, "Lighter sidebar")).toHaveAttribute("data-status", "working", { timeout: 10_000 });
  await page.getByTestId("chat-new").click();
  await say(page, "Rounder cards");
  // It waits for the first message to make the design, which takes a while on a busy machine.
  await expect(entry(page, "Rounder cards")).toHaveAttribute("data-status", "working", { timeout: 90_000 });
  await expect(entry(page, "Lighter sidebar")).toHaveCount(0);
  await expect(page.getByTestId("chat-title")).not.toHaveText(/header|sidebar/i);
  const rows = page.getByTestId("chat-row");
  await page.getByTestId("chat-list-open").click();
  // The chat just sent to is the first row, and is called New chat only until the list has its name.
  await rows
    .filter({ hasNotText: /New chat|Rounder cards/ })
    .first()
    .click();
  await expect(entry(page, "Rounder cards")).toHaveCount(0);
  hold!.release();
  await page.getByTestId("chat-list-open").click();
  await rows.filter({ hasText: "Rounder cards" }).click({ timeout: 60_000 });
  await expect(entry(page, "Rounder cards")).toHaveAttribute("data-status", /landed|done/, { timeout: 90_000 });
  await expect(page.getByTestId("chat-entry")).toHaveCount(1);
});

test("a failure says what to do, in plain words; Try again takes its place, also after a reload", async ({ page }) => {
  const before = readFileSync(join(designDir(app), REL), "utf8");
  const failing = async (how: string, said: string) => {
    writeFileSync(failFile, how);
    await say(page, said);
    const card = entry(page, said).getByTestId("run-failure");
    await expect(card).toBeVisible({ timeout: 60_000 });
    return card;
  };
  try {
    const signIn = await failing("auth", "Calmer table");
    await expect(signIn).toContainText("You're signed out of Claude. Nothing changed. Sign in, then try again.");
    await expect(signIn.locator(".v-act--primary")).toHaveText("Sign in");
    const limit = await failing("plan-limit", "Wider table");
    await expect(limit).toContainText(/plan's limit\. Nothing changed\. It ends (at|on) .*3:45/);
    await expect(limit).toContainText("You can still edit the page by hand.");
    await expect(limit.locator(".v-act--primary")).toHaveText("Try again");
    await page.screenshot({ path: process.env.SHOT_PLAN ?? test.info().outputPath("plan-limit.png") });
    const model = await failing("model-limit", "Denser table");
    await expect(model).toContainText("limit for this model.");
    await expect(model.locator(".v-act--primary")).toHaveText("Choose another model");
    await expect(model.getByTestId("run-retry")).toBeVisible();
    await page.screenshot({ path: process.env.SHOT_MODEL ?? test.info().outputPath("model-limit.png") });
    const crash = await failing("crash", "Break the table");
    await expect(crash).toContainText("Claude stopped before it finished. Nothing changed.");
    await expect(crash.locator(".v-act--primary")).toHaveText("Try again");
    expect(readFileSync(join(designDir(app), REL), "utf8")).toBe(before);
  } finally {
    rmSync(failFile, { force: true });
  }
  await open(page);
  await entry(page, "Break the table").getByTestId("run-retry").click({ timeout: 30_000 });
  await expect(entry(page, "Break the table")).toHaveAttribute("data-status", /landed|done/, { timeout: 90_000 });
  await expect(entry(page, "Break the table")).toHaveCount(1);
});

test("a change to how the app works asks first, also after a reload: No drops it, Yes makes it", async ({ page }) => {
  const line = "const fakeOverdueFirst = ";
  // Auto, the default, makes it without asking.
  const looksOnly = async () => {
    await page.getByTestId("composer-where").click();
    await page.getByTestId("composer-mode-visual").click();
  };
  await pickHeader(page);
  await looksOnly();
  await say(page, "Sort overdue first fake:sort");
  const card = page.getByTestId("run-approval");
  await expect(card).toContainText("This changes how your app works, not just how it looks.", { timeout: 60_000 });
  expect(readFileSync(join(designDir(app), REL), "utf8")).not.toContain(line);
  await open(page);
  await expect(card).toHaveCount(1, { timeout: 30_000 });
  await card.getByTestId("run-skip").click();
  await expect(entry(page, "Sort overdue first fake:sort")).toContainText("You said no. Nothing changed.", { timeout: 15_000 });
  expect(readFileSync(join(designDir(app), REL), "utf8")).not.toContain(line);

  await pickHeader(page);
  await looksOnly();
  await say(page, "Sort them again fake:sort");
  await expect(card).toHaveCount(1, { timeout: 60_000 });
  await card.getByTestId("run-allow").click();
  await expect(entry(page, "Sort them again fake:sort").getByTestId("chat-changes")).toBeVisible({ timeout: 30_000 });
  expect(readFileSync(join(designDir(app), REL), "utf8")).toContain(line);
});

test("a question waits in the chat, also after a reload; the answer lets it go on", async ({ page }) => {
  await pickHeader(page);
  await say(page, "Bolder header ask: Bold or caps?");
  const q = page.getByTestId("run-question");
  await expect(q.getByTestId("run-question-text")).toHaveText("Bold or caps?", { timeout: 60_000 });
  await open(page);
  await expect(q).toBeVisible({ timeout: 30_000 });
  // Playwright's click also waits for the frames that the reload is still loading, which takes long on a busy machine.
  await q.getByTestId("run-quick-answer").filter({ hasText: "Yes" }).click({ timeout: 90_000 });
  await expect(q).toHaveCount(0, { timeout: 15_000 });
  const e = entry(page, "Bolder header ask: Bold or caps?");
  // The fake agent makes the same edit each time, so it may change nothing after the tests above.
  await expect(e).toHaveAttribute("data-status", /landed|done/, { timeout: 90_000 });
  await expect(e).toContainText("Bold or caps? Yes");
});

test("changed by hand while it waited: both versions are shown, and the change on the page can stay", async ({ page }) => {
  await pickHeader(page);
  await say(page, "Heavier header ask: Bold or caps?");
  const e = entry(page, "Heavier header ask: Bold or caps?");
  await expect(e.getByTestId("run-question")).toBeVisible({ timeout: 60_000 });
  const before = readFileSync(join(designDir(app), REL), "utf8");
  const byHand = before.replace(/(<th[^>]*>\s*)Status/, "$1State");
  expect(byHand).not.toBe(before);
  writeFileSync(join(designDir(app), REL), byHand);
  await e.getByTestId("run-quick-answer").filter({ hasText: "Yes" }).click();
  const clash = page.getByTestId("run-clash");
  await expect(clash).toBeVisible({ timeout: 30_000 });
  await expect(clash.getByTestId("run-clash-ours")).toContainText("Status");
  await expect(clash.getByTestId("run-clash-theirs")).toContainText("State");
  expect(await clash.innerText()).not.toMatch(GIT_WORDS);
  await clash.getByTestId("run-keep-theirs").click();
  await expect(clash).toHaveCount(0, { timeout: 30_000 });
  expect(readFileSync(join(designDir(app), REL), "utf8")).toBe(byHand);
  writeFileSync(join(designDir(app), REL), before);
});

test("Prototype makes a page of its own on the canvas and leaves the app alone", async ({ page }) => {
  await page.getByTestId("composer-where").click();
  await page.getByTestId("composer-where-prototype").click();
  await say(page, "A page for refunds");
  await expect(entry(page, "A page for refunds")).toHaveAttribute("data-status", /landed|done/, { timeout: 90_000 });
  await expect(page.locator('[data-frame-name="A page for refunds"]')).toBeAttached({ timeout: 30_000 });
});

test("New prototype in Pages asks what to try and makes it in a chat of its own, also from the list of chats", async ({ page }) => {
  // Something was asked in this design before, and the list of its chats is showing.
  await say(page, "A page for credit notes");
  await expect(entry(page, "A page for credit notes")).toHaveAttribute("data-status", /landed|done/, { timeout: 90_000 });
  await page.getByTestId("chat-list-open").click();
  await page.getByTestId("rail-pages").click();
  await page.getByTestId("prototype-new").click();
  const sheet = page.getByTestId("make-prototype");
  await expect(sheet.getByTestId("make-prototype-go")).toBeDisabled();
  await sheet.getByTestId("make-prototype-text").fill("A page for payouts");
  await sheet.getByTestId("make-prototype-go").click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("composer-where")).toHaveText("Prototype");
  await expect(entry(page, "A page for payouts")).toHaveAttribute("data-status", /landed|done/, { timeout: 90_000 });
  await expect(entry(page, "A page for credit notes")).toHaveCount(0);
  await page.getByTestId("rail-pages").click();
  await expect(page.getByTestId("prototype-row").filter({ hasText: "A page for payouts" })).toBeVisible({ timeout: 30_000 });
  // Its steps are not pages a new design can have.
  await page.getByTestId("editor-session").click();
  await page.getByRole("button", { name: "New design", exact: true }).last().click();
  await page.getByTestId("new-design").getByRole("radio", { name: "Choose pages" }).click();
  await expect(page.getByTestId("new-design")).not.toContainText("__inspa");
});
