// Drives the installed 0.0.1: opens a project, waits for the button, presses Restart and update.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
const [pw, dir, out] = process.argv.slice(2);
const { chromium } = createRequire(join(pw, "x.js"))("playwright-core");
mkdirSync(out, { recursive: true });
let browser;
for (let i = 0; !browser && i < 60; i++) browser = await chromium.connectOverCDP("http://127.0.0.1:9222").catch(() => sleep(1000));
let page;
for (let i = 0; !page && i < 60; i++)
  if (
    !(page = browser
      .contexts()[0]
      ?.pages()
      .find((p) => p.url().startsWith("http")))
  )
    await sleep(1000);
page.setDefaultTimeout(60_000);
await page.getByTestId("tab-home").waitFor();
await page.goto(`${new URL(page.url()).origin}/?open=${encodeURIComponent(dir)}`);
await page.getByTestId("tab").waitFor();
await page.frameLocator('[data-testid="tab-frame"]').getByTestId("rail-chat").waitFor();
console.log("a project is open");
await page.getByTestId("update-ready").waitFor();
await page.screenshot({ path: join(out, "a-button.png") });
// From Settings inside the project's tab, as well as from the button.
const tab = page.frameLocator('[data-testid="tab-frame"]');
await tab.locator("body").press("Control+,");
await tab.getByTestId("settings-updates").click();
await page.getByTestId("update-install").waitFor();
await page.screenshot({ path: join(out, "b-dialog.png") });
await page.getByTestId("update-install").click();
console.log("pressed Restart and update");
await sleep(400);
await page.screenshot({ path: join(out, "c-installing.png") }).catch(() => {});
process.exit(0);
