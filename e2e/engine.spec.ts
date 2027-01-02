// Engines on examples/ledgerly: swapped on the page of skills, one of your own made there, and a request without the
// editor (`inspa run`) that works by it.
import { execFileSync, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { designDir, killTree, makeDemoCopy, removeDir, startInspa } from "./helpers";

let app = "";
let inspa: ChildProcess | undefined;

test.use({ actionTimeout: 20_000 });
test.afterEach(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
});

test("an engine is swapped, one of your own is made, and a request from the terminal goes to the open project", async ({ page }) => {
  test.setTimeout(180_000);
  app = makeDemoCopy(".e2e-engine-");
  const started = await startInspa(app);
  inspa = started.child;
  await page.addInitScript(() => localStorage.setItem("inspa.editor.welcomed", "1"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(new URL("/", started.url).toString());
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });

  await page.getByTestId("rail-extras").click();
  const engines = page.getByTestId("extras-engine");
  await expect(engines.getByTestId("engine-standard")).toContainText("In use");
  await engines.getByRole("button", { name: "Use Careful" }).click();
  await expect(engines.getByTestId("engine-careful")).toContainText("In use");

  await engines.getByTestId("engine-new").click();
  await engines.getByLabel("Name").fill("Our way");
  await engines.getByRole("button", { name: "Make it" }).click();
  await expect(engines.getByTestId("engine-our-way")).toContainText("In use");
  await expect(engines).toContainText("inspa/engines/our-way");
  expect(readFileSync(join(app, "inspa/engines/our-way/engine.json"), "utf8")).toContain('"always"');
  // A choice of how to work isn't a change to the app, so it makes no design.
  expect(designDir(app)).toBe(app);

  // The message box names it and swaps it too.
  await page.keyboard.press("Escape");
  const inBox = page.getByTestId("composer-engine");
  await expect(inBox).toHaveText("Our way");
  await inBox.click();
  await page.getByTestId("composer-engine-quick").click();
  await expect(inBox).toHaveText("Quick");
  await inBox.click();
  await expect(page.getByTestId("composer-engine-quick")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("composer-engine-make").click();
  await expect(engines.getByTestId("engine-quick")).toContainText("In use");
  await engines.getByRole("button", { name: "Use Our way" }).click();
  await expect(inBox).toHaveText("Our way");

  const bin = join(import.meta.dirname, "../packages/cli/bin/inspa.js");
  const said = execFileSync(process.execPath, [bin, "run", "make the buttons rounder", "--page", "/invoices", "--json"], {
    cwd: app,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const result = JSON.parse(said) as { ok: boolean; files: string[]; design?: { name: string } };
  expect(result).toMatchObject({ ok: true, design: { name: "New design" } });
  expect(existsSync(join(designDir(app), result.files[0]!))).toBe(true);
});
