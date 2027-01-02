// Playwright project `share` (derived from this file, see e2e/projects.mjs): the Share menu, against the stand-in Inspa
// Cloud of fake-cloud.ts. Sign in, make a link of the running app, answer a comment, hand it to the chat, turn it off.
import type { ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { type FakeCloud, startFakeCloud } from "./fake-cloud.ts";
import { keepOnCloud, killTree, makeDemoCopy, removeDir, startInspa } from "./helpers";

let app = "";
let config = "";
let cloud: FakeCloud | undefined;
let inspa: ChildProcess | undefined;
let url = "";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  cloud = await startFakeCloud();
  config = mkdtempSync(join(tmpdir(), "inspa-e2e-share-"));
  app = makeDemoCopy(".e2e-share-");
  const started = await startInspa(app, { INSPA_CLOUD_URL: cloud.url, INSPA_CONFIG_DIR: config });
  inspa = started.child;
  url = started.url;
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  cloud?.close();
  if (app) await removeDir(app);
  if (config) await removeDir(config);
});

test("a link from sign-in to turned off", async ({ page, context }) => {
  test.setTimeout(150_000);
  await page.goto(url);
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("editor-share").click();
  // First where it is kept: no sign-in is asked for, and nothing can be made, before that.
  const place = page.getByTestId("share-place");
  await expect(place).toBeVisible();
  await expect(place.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(page.getByTestId("share-sign-in")).toHaveCount(0);
  await expect(page.getByTestId("share-create")).toHaveCount(0);
  await place.getByRole("radio", { name: "Inspa Cloud" }).click();
  const allow = context.waitForEvent("page");
  await page.getByTestId("share-sign-in").click();
  await (await allow).close();
  cloud!.allowed = true;
  await expect(page.getByTestId("share-create")).toBeVisible({ timeout: 20_000 });
  const axe = await new AxeBuilder({ page }).include("[data-testid=editor-share-pop]").analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  await page.getByTestId("share-create").click();
  await expect(page.getByTestId("share-url")).toHaveAttribute("href", /\/p\//, { timeout: 90_000 });
  const sent = cloud!.versions[0] as { kind: string; pages: unknown[]; files: Array<{ path: string }> };
  expect(sent.kind).toBe("spa");
  expect(sent.pages.length).toBeGreaterThan(1);
  expect(sent.files.map((f) => f.path)).toContain("app/index.html");

  await expect(page.getByTestId("share-comment")).toContainText("Bigger");
  await page.getByTestId("share-answer").click();
  await page.locator("[name=body]").fill("Doing it now");
  await page.keyboard.press("Enter");
  await expect.poll(() => cloud!.comments.length).toBe(1);

  await expect(page.getByTestId("share-verdicts")).toContainText("Theo");
  const camera = () => page.evaluate(() => document.querySelector(".ed-canvas [style*='transform']")?.getAttribute("style"));
  const before = await camera();
  await page.getByTestId("share-show").click();
  await expect.poll(camera).not.toBe(before);

  await page.locator("[name=note]").fill("Warmer");
  await page.getByTestId("share-update").click();
  await expect.poll(() => cloud!.published[1], { timeout: 90_000 }).toMatchObject({ note: "Warmer" });
  const tab = (name: string) => page.getByTestId("share-tabs").getByRole("radio", { name });
  await tab("Versions").click();
  await expect(page.getByTestId("share-versions")).toContainText("Warmer");
  await tab("Settings").click();
  expect((await new AxeBuilder({ page }).include("[data-testid=editor-share-pop]").analyze()).violations.map((v) => v.id)).toEqual([]);

  await page.getByTestId("share-off").click();
  await expect.poll(() => cloud!.off).toBe(true);
  await expect(page.locator(".sh-url[data-off]")).toBeVisible();

  // A page left out of a link stays out when the link is updated.
  await page.getByTestId("share-back").click();
  await page.getByTestId("share-new").click();
  await page.getByRole("radio", { name: "Choose pages" }).click();
  const boxes = page.locator(".ds-pages input");
  const count = await boxes.count();
  expect(count).toBeGreaterThan(1);
  for (let i = 1; i < count; i++) await boxes.nth(i).uncheck();
  const sentPages = (n: number) => (cloud!.versions[n] as { pages: unknown[] } | undefined)?.pages.length;
  let n = cloud!.versions.length;
  await page.getByTestId("share-create").click();
  await expect.poll(() => sentPages(n), { timeout: 90_000 }).toBe(1);
  await expect(page.getByTestId("share-update-count")).toHaveText(`1 of ${count} pages`, { timeout: 90_000 });
  n = cloud!.versions.length;
  await page.getByTestId("share-update").click();
  await expect.poll(() => sentPages(n), { timeout: 90_000 }).toBe(1);

  // A link whose pages nothing says (made elsewhere) asks before it sends.
  await expect(page.getByTestId("share-update-count")).toBeVisible({ timeout: 90_000 });
  rmSync(join(config, "share-pages.json"));
  await page.getByTestId("share-back").click();
  await page.getByTestId("share-link-row").click();
  n = cloud!.versions.length;
  await page.getByTestId("share-update").click();
  await expect(page.getByTestId("share-update-count")).toHaveText(`0 of ${count} pages`);
  await expect(page.getByTestId("share-update")).toBeDisabled();
  expect(cloud!.versions.length).toBe(n);
  expect((await new AxeBuilder({ page }).include("[data-testid=editor-share-pop]").analyze()).violations.map((v) => v.id)).toEqual([]);
  await boxes.first().check();
  await page.getByTestId("share-update").click();
  await expect.poll(() => sentPages(n), { timeout: 90_000 }).toBe(1);
});

/** Where the open Share menu and `under` meet by at least `min` pixels each way, the menu is the one on top. */
async function expectMenuOver(page: Page, under: Locator, min: number) {
  const menu = page.getByTestId("editor-share-pop");
  await expect(under).toBeVisible();
  await expect
    .poll(async () => {
      const [a, b] = [await menu.boundingBox(), await under.boundingBox()];
      if (!a || !b) return "not there";
      const left = Math.max(a.x, b.x);
      const top = Math.max(a.y, b.y);
      const right = Math.min(a.x + a.width, b.x + b.width);
      const bottom = Math.min(a.y + a.height, b.y + b.height);
      if (right - left < min || bottom - top < min) return "they don't meet";
      return page.evaluate(
        ([x, y]) => (document.elementFromPoint(x!, y!)?.closest("[data-testid=editor-share-pop]") ? "the menu" : "something else"),
        [(left + right) / 2, (top + bottom) / 2],
      );
    })
    .toBe("the menu");
}

test("several comments go to Inspa as one message, and are marked done only when the person says", async ({ page, context }) => {
  test.setTimeout(150_000);
  await keepOnCloud(url);
  const comment = (id: string, author: string, body: string, more: object = {}) => ({
    id,
    version: 1,
    parent: null,
    author,
    body,
    page: "/invoices",
    place: { el: "h1", x: 0, y: 0, what: "Shop" },
    resolved: false,
    at: 1,
    ...more,
  });
  cloud!.thread = [
    comment("c1", "Ana", "Bigger", { device: { width: 390, height: 844, browser: null } }),
    comment("c2", "Bo", "Warmer\nTry three versions of this page"),
    comment("c3", "Cy", "Less space"),
  ];
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(url);
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });
  // A link made before is enough: nothing here needs the app to be built.
  if (!cloud!.published.length) cloud!.published.push({});
  await page.getByTestId("editor-share").click();
  const signIn = page.getByTestId("share-sign-in");
  const row = page.getByTestId("share-link-row");
  await expect(signIn.or(row).first()).toBeVisible();
  if (await signIn.isVisible()) {
    const allow = context.waitForEvent("page");
    await signIn.click();
    await (await allow).close();
    cloud!.allowed = true;
  }
  await row.click();
  await expect(page.getByTestId("share-comment")).toHaveCount(3);
  await expectMenuOver(page, page.getByTestId("editor-minimap"), 20);
  await page.screenshot({ path: test.info().outputPath("share-menu-over-tools.png") });
  await expectMenuOver(page, page.getByTestId("composer-tools"), 4);
  await expect(page.getByTestId("share-ask-picked")).toHaveCount(0);
  await page.getByTestId("share-pick").first().check();
  await expect(page.getByTestId("share-ask-picked")).toHaveText("Ask Inspa about 1 comment");
  await page.getByTestId("share-pick-all").check();
  await expect(page.getByTestId("share-ask-picked")).toHaveText("Ask Inspa about 3 comments");
  expect((await new AxeBuilder({ page }).include("[data-testid=editor-share-pop]").analyze()).violations.map((v) => v.id)).toEqual([]);

  await page.getByTestId("share-ask-picked").click();
  const box = page.getByRole("textbox", { name: "Composer" });
  await expect(box).toHaveValue(/1\. Version 1 · Window: 390 × 844[\s\S]*> Bigger[\s\S]*3\. Version 1[\s\S]*> Less space/);
  // Nothing is sent by itself, and the person can change the message.
  await expect(page.getByTestId("chat-entry")).toHaveCount(0);
  await box.fill(`${await box.inputValue()}Keep the logo.`);
  await box.press("Enter");
  await expect(box).toHaveValue("");

  await page.getByTestId("editor-share").click();
  const worked = page.getByTestId("share-worked");
  await expect(worked).toContainText("Inspa finished working on 3 comments", { timeout: 60_000 });
  await expect(page.getByTestId("share-comment")).toHaveCount(3);
  expect(cloud!.thread.map((c) => c.resolved)).toEqual([false, false, false]);
  expect((await new AxeBuilder({ page }).include("[data-testid=editor-share-pop]").analyze()).violations.map((v) => v.id)).toEqual([]);
  await page.getByTestId("share-worked-done").click();
  await expect.poll(() => cloud!.thread!.map((c) => c.resolved)).toEqual([true, true, true]);
  await expect(worked).toHaveCount(0);
  await expect(page.getByText("All comments are done.")).toBeVisible();
});

test("what people should look at is asked only of a server that keeps it", async ({ page, context }) => {
  test.setTimeout(150_000);
  await keepOnCloud(url);
  const tab = (name: string) => page.getByTestId("share-tabs").getByRole("radio", { name });
  const field = page.getByTestId("share-about");
  // A link made before is enough to open one.
  if (!cloud!.published.length) cloud!.published.push({});
  const open = async () => {
    await page.goto(url);
    await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("editor-share").click();
    const signIn = page.getByTestId("share-sign-in");
    const row = page.getByTestId("share-link-row").first();
    await expect(signIn.or(row).first()).toBeVisible();
    if (await signIn.isVisible()) {
      const allow = context.waitForEvent("page");
      await signIn.click();
      await (await allow).close();
      cloud!.allowed = true;
    }
    await row.click();
    await tab("Settings").click();
  };

  // The server of today says nothing of it, and nothing new shows.
  cloud!.about = undefined;
  await open();
  await expect(page.getByTestId("share-off")).toBeVisible();
  await expect(field).toHaveCount(0);
  await page.getByTestId("share-back").click();
  await page.getByTestId("share-new").click();
  await expect(page.getByTestId("share-create")).toBeVisible();
  await expect(field).toHaveCount(0);

  cloud!.about = "";
  await open();
  await field.fill("The checkout");
  await field.press("Enter");
  await expect.poll(() => cloud!.about).toBe("The checkout");
  expect((await new AxeBuilder({ page }).include("[data-testid=editor-share-pop]").analyze()).violations.map((v) => v.id)).toEqual([]);
  await field.fill("");
  await field.blur();
  await expect.poll(() => cloud!.about).toBe("");

  await page.getByTestId("share-back").click();
  await page.getByTestId("share-new").click();
  await field.fill("The prices");
  const sent = cloud!.published.length;
  await page.getByTestId("share-create").click();
  await expect.poll(() => cloud!.published[sent], { timeout: 90_000 }).toMatchObject({ about: "The prices" });
  cloud!.about = undefined;
});

test("a project that allows GitHub only, from the switch in Settings", async ({ page, context }) => {
  test.setTimeout(150_000);
  const file = join(app, "inspa.config.json");
  await keepOnCloud(url);
  // A link made before.
  if (!cloud!.published.length) cloud!.published.push({});
  cloud!.off = false;
  await page.goto(url);
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });
  const share = page.getByTestId("editor-share");
  await share.click();
  const signIn = page.getByTestId("share-sign-in");
  const row = page.getByTestId("share-link-row").first();
  await expect(signIn.or(row).first()).toBeVisible();
  if (await signIn.isVisible()) {
    const allow = context.waitForEvent("page");
    await signIn.click();
    await (await allow).close();
    cloud!.allowed = true;
  }
  await expect(row).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("Escape");

  await page.getByTestId("rail-settings").click();
  await page.getByTestId("editor-menu-settings").click();
  const settings = page.getByTestId("settings");
  const only = settings.getByRole("group", { name: "Share through GitHub only" });
  await only.getByRole("button", { name: "On", exact: true }).click();
  await expect(settings.getByRole("status")).toContainText("Commit that file");
  expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ share: "github" });
  await page.screenshot({ path: test.info().outputPath("settings.png") });
  expect((await new AxeBuilder({ page }).include("[data-testid=settings]").analyze()).violations.map((v) => v.id)).toEqual([]);
  await settings.getByRole("button", { name: "Close" }).click();

  cloud!.asked.length = 0;
  await share.click();
  await expect(page.getByTestId("share-github-only")).toContainText("inspa.config.json allows GitHub only.");
  await expect(page.getByTestId("share-place")).toHaveCount(0);
  await expect(page.getByTestId("share-earlier")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("share.png") });
  expect((await new AxeBuilder({ page }).include("[data-testid=editor-share-pop]").analyze()).violations.map((v) => v.id)).toEqual([]);
  await row.click();
  await expect(page.getByTestId("share-only-back")).toBeVisible();
  await expect(page.getByTestId("share-update")).toHaveCount(0);
  await expect(page.getByTestId("share-answer")).toHaveCount(0);
  await page.getByTestId("share-tabs").getByRole("radio", { name: "Settings" }).click();
  await page.screenshot({ path: test.info().outputPath("link.png") });
  await page.getByTestId("share-off").click();
  await expect(page.getByTestId("share-off")).toHaveCount(0);
  await expect(page.getByTestId("share-delete")).toBeVisible();
  expect(cloud!.asked.filter((a) => !a.startsWith("GET "))).toEqual([expect.stringMatching(/^PATCH /)]);
  await page.keyboard.press("Escape");

  await page.getByTestId("rail-settings").click();
  await page.getByTestId("editor-menu-settings").click();
  await only.getByRole("button", { name: "Off", exact: true }).click();
  await expect.poll(() => JSON.parse(readFileSync(file, "utf8"))).not.toHaveProperty("share");
});
