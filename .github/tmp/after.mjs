// Inspa opened again by itself, on the new version.
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
const [pw, out] = process.argv.slice(2);
const { chromium } = createRequire(join(pw, "x.js"))("playwright-core");
let browser;
for (let i = 0; !browser && i < 60; i++) browser = await chromium.connectOverCDP("http://127.0.0.1:9222").catch(() => sleep(1000));
const page = browser.contexts()[0].pages()[0];
page.setDefaultTimeout(30_000);
await page.getByTestId("tab-home").waitFor();
await page.waitForFunction(() => window.__INSPA_UPDATE__?.state === "latest");
console.log("after:", JSON.stringify(await page.evaluate(() => window.__INSPA_UPDATE__)));
await page.getByTestId("home-settings").click();
await page.getByTestId("settings-updates").click();
await page.getByText("Inspa is up to date").waitFor();
await page.screenshot({ path: join(out, "d-after.png") });
process.exit(0);
