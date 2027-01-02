// Playwright project `share-news` (derived from this file, see e2e/projects.mjs): a comment somebody leaves on a shared
// link shows up in Inspa, against the stand-in Inspa Cloud of fake-cloud.ts.
import type { ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { type FakeCloud, startFakeCloud } from "./fake-cloud.ts";
import { keepOnCloud, killTree, makeDemoCopy, removeDir, startInspa } from "./helpers";

let app = "";
let config = "";
let cloud: FakeCloud | undefined;
let inspa: ChildProcess | undefined;
let url = "";

/** The view is kept, as it is for a person (the tests' helper turns that off). */
const env = () => ({ INSPA_CLOUD_URL: cloud!.url, INSPA_CONFIG_DIR: config, INSPA_KEEP_VIEW: "1" });

const said = (id: string, author: string, body: string) => ({
  id,
  version: 1,
  parent: null,
  author,
  body,
  page: "/invoices",
  place: null,
  resolved: false,
  at: Date.now(),
});

test.beforeAll(async () => {
  test.setTimeout(120_000);
  cloud = await startFakeCloud();
  // A link that is already there, with a comment.
  cloud.published.push({});
  cloud.thread = [said("c1", "Theo", "Earlier")];
  config = mkdtempSync(join(tmpdir(), "inspa-e2e-share-news-"));
  app = makeDemoCopy(".e2e-share-news-");
  const started = await startInspa(app, env());
  inspa = started.child;
  url = started.url;
  await keepOnCloud(url);
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  cloud?.close();
  if (app) await removeDir(app);
  if (config) await removeDir(config);
});

/** As when the person comes back to the window, which Inspa takes at most every few seconds. */
const comeBack = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

test("a new comment shows on Share, opens from the message and stays seen", async ({ page, context }) => {
  test.setTimeout(150_000);
  await page.goto(url);
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });
  const share = page.getByTestId("editor-share");
  await share.click();
  const allow = context.waitForEvent("page");
  await page.getByTestId("share-sign-in").click();
  await (await allow).close();
  cloud!.allowed = true;
  await expect(page.getByTestId("share-link-row")).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("Escape");
  // The first look is kept; what it found is no news.
  await expect.poll(() => page.evaluate(() => localStorage.getItem("inspa.share.seen"))).toContain("c1");
  await expect(share).toHaveAccessibleName("Share");

  cloud!.thread!.push(said("c2", "Ana", "Bigger, please"));
  const message = page.getByText("Ana commented on Shop");
  await expect(async () => {
    await comeBack(page);
    await expect(message).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 40_000 });
  await expect(share).toHaveAccessibleName("Share, 1 new comment");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(page.getByTestId("share-comments")).toContainText("Bigger, please");
  await expect(share).toHaveAccessibleName("Share");
  await page.keyboard.press("Escape");

  // Another start, on another port: what was seen is still seen.
  // Only the kept value counts: the rest of the answer is random ids, which can hold "c2" by chance.
  const saved = () =>
    page.evaluate(async () => {
      const kept = (await (await fetch("/api/view-state")).json()) as { project: { values: Record<string, string> } | null };
      return kept.project?.values["inspa.share.seen"] ?? "";
    });
  await expect.poll(saved).toContain('"c2"');
  await killTree(inspa!);
  const again = await startInspa(app, env());
  inspa = again.child;
  await page.goto(again.url);
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });
  cloud!.thread!.push(said("c3", "Theo", "And the header"));
  await expect(async () => {
    await comeBack(page);
    await expect(share).toHaveAccessibleName("Share, 1 new comment", { timeout: 1000 });
  }).toPass({ timeout: 40_000 });
});
