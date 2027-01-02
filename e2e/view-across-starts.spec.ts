// Playwright project `view-across-starts` (derived from this file, see e2e/projects.mjs): every start has another port,
// so another localStorage. The zoom, a moved page and a closed hint are as they were left all the same.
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
  config = mkdtempSync(join(tmpdir(), "inspa-e2e-view-"));
  app = makeDemoCopy(".e2e-view-");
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

const pages = (page: Page) =>
  page.locator("[data-frame]").evaluateAll((els) => els.map((el) => `${(el as HTMLElement).style.left} ${(el as HTMLElement).style.top}`));

test("the zoom, a moved page and a closed hint are as they were left", async ({ page }) => {
  test.setTimeout(200_000);
  const first = await start(page);
  const hint = page.getByTestId("editor-hint-edit");
  await hint.getByRole("button", { name: "Close this hint" }).click();
  await expect(hint).toHaveCount(0);
  const before = await pages(page);
  const head = (await page.getByTestId("editor-frame-header").first().boundingBox())!;
  await page.mouse.move(head.x + 20, head.y + 11);
  await page.mouse.down();
  await page.mouse.move(head.x + 60, head.y + 91, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => pages(page)).not.toEqual(before);
  const moved = await pages(page);
  const pct = page.getByTestId("editor-zoom-pct");
  const fitted = await pct.textContent();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+0");
  await expect(pct).toHaveText("100%");
  expect(fitted).not.toBe("100%");
  // Long enough for the camera to be saved and sent.
  await expect
    .poll(async () => {
      const kept = (await (await page.request.get(`${first}/api/view-state`)).json()) as { project: { values: Record<string, string> } | null };
      return Object.entries(kept.project?.values ?? {}).some(([k, v]) => k.startsWith("inspa.editor.camera:") && v.includes('"zoom":1}'));
    })
    .toBe(true);

  await killTree(inspa!);
  const second = await start(page);
  expect(second).not.toBe(first);
  await expect(pct).toHaveText("100%");
  expect(await pages(page)).toEqual(moved);
  await expect(hint).toHaveCount(0);
});
