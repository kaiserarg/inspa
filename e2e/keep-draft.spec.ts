// Playwright project `keep-draft` (derived from this file, see e2e/projects.mjs): what isn't sent yet is still in the
// chat box after a reload and after a second start on another port, and a message that was sent doesn't come back.
import type { ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { killTree, makeDemoCopy, removeDir, startInspa } from "./helpers";

let app = "";
let config = "";
let inspa: ChildProcess | undefined;

test.beforeAll(() => {
  config = mkdtempSync(join(tmpdir(), "inspa-e2e-draft-"));
  app = makeDemoCopy(".e2e-draft-");
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
  if (config) await removeDir(config);
});

async function start(page: Page): Promise<string> {
  const started = await startInspa(app, { INSPA_KEEP_VIEW: "1", INSPA_CONFIG_DIR: config });
  inspa = started.child;
  await page.goto(started.url);
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });
  return new URL(started.url).origin;
}

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpk3QAAAABJRU5ErkJggg==", "base64");

test("an unsent message survives a reload and a second start", async ({ page }) => {
  test.setTimeout(200_000);
  const first = await start(page);
  const box = page.getByTestId("composer-input");
  const attached = page.getByTestId("composer-attachment");
  await box.click();
  await box.fill("Make the title bigger");
  await page.getByTestId("composer").locator('input[type="file"]').setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: PNG });
  await expect(attached).toContainText("shot.png");

  await page.reload();
  await expect(box).toHaveValue("Make the title bigger", { timeout: 60_000 });
  await expect(attached).toContainText("shot.png");

  await killTree(inspa!);
  expect(await start(page)).not.toBe(first);
  await expect(box).toHaveValue("Make the title bigger");
  await expect(attached).toContainText("shot.png");

  await box.press("Enter");
  await expect(box).toHaveValue("");
  await expect(attached).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("chat-body")).toBeVisible();
  await expect(box).toHaveValue("");
  await expect(attached).toHaveCount(0);
});
