// A project with a component library of the company's beside its own components: both are named in the library and in
// Assets, one can be looked at alone, and a component of the package goes on a page with its import. On a copy of
// examples/ledgerly with the fake agent.
import type { ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { designDir, killTree, libraryUrl, makeDemoCopy, openAssets, removeDir, seedWorkspace, startInspa } from "./helpers";
import { git } from "./inspa-process";

let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  app = makeDemoCopy(".e2e-several-");
  const kit = join(app, "node_modules/@acme/ui");
  mkdirSync(kit, { recursive: true });
  writeFileSync(join(kit, "package.json"), JSON.stringify({ name: "@acme/ui", version: "1.0.0", type: "module", main: "index.js" }));
  writeFileSync(
    join(kit, "index.js"),
    `import { createElement } from "react";
export const Ribbon = ({ children }) => createElement("b", { style: { padding: 8, background: "gold" } }, children);
export const Meter = ({ value }) => createElement("progress", { value, max: 100 });
`,
  );
  const manifest = JSON.parse(readFileSync(join(app, "package.json"), "utf8")) as { dependencies: Record<string, string> };
  manifest.dependencies["@acme/ui"] = "^1.0.0";
  writeFileSync(join(app, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  const settings = join(app, "src/settings/SettingsPage.tsx");
  writeFileSync(
    settings,
    `import { Meter, Ribbon } from "@acme/ui";\n${readFileSync(settings, "utf8").replace("    </>", "      <Ribbon>From the company kit</Ribbon>\n      <Meter value={40} />\n    </>")}`,
  );
  // A design is made from what is committed.
  git(app, "commit", "-qam", "use the company kit", "--no-gpg-sign");
  seedWorkspace(app, {
    schemaVersion: 2,
    screens: [{ id: "s1", route: "/invoices", label: "Invoices", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 }],
    sections: [],
    flows: [],
  });
  const started = await startInspa(app);
  inspa = started.child;
  baseUrl = started.url;
});
test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
});

test("the library names each one and shows one alone", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(libraryUrl(baseUrl));
  const pick = page.getByTestId("library-pick");
  await expect(pick).toHaveText(["All", "Your own", "@acme/ui"], { timeout: 60_000 });
  await expect(page.locator('[data-testid="library-part"][data-name="Ribbon"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-testid="library-part"][data-name="Button"]')).toBeVisible();
  await pick.nth(2).click();
  await expect(page.getByTestId("library-group")).toContainText("@acme/ui");
  await expect(page.getByTestId("library-part")).toHaveCount(2, { timeout: 30_000 });
  await pick.nth(1).click();
  await expect(page.locator('[data-testid="library-part"][data-name="Button"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-testid="library-part"][data-name="Ribbon"]')).toHaveCount(0);
  await pick.first().click();
  await expect(page.getByTestId("library-colors-card")).toBeVisible();
});

test("Assets looks through one library, and a package's component goes on a page", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(new URL("/?tab=several", baseUrl).toString());
  await expect(page.getByTestId("editor-frame")).toHaveCount(1, { timeout: 30_000 });
  const button = await openAssets(page);
  await page.getByTestId("assets-which").click();
  await page.getByRole("menuitemradio", { name: "@acme/ui" }).click();
  await expect(button).toHaveCount(0);
  await expect(page.getByTestId("library-card")).toHaveCount(2, { timeout: 30_000 });
  await page.locator('[data-testid="library-card"][data-name="Ribbon"]').click();
  await page.getByTestId("assets-put").click();
  const frame = (await page.getByTestId("editor-frame").boundingBox())!;
  const to = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
  await page.mouse.move(to.x - 40, to.y - 40);
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await expect(page.locator(".ed-ld > [data-on]").first()).toBeVisible({ timeout: 15_000 });
  await page.mouse.click(to.x, to.y);
  await expect(page.getByTestId("library-note")).toContainText("Added Ribbon", { timeout: 60_000 });
  const shown = page.frameLocator('[data-testid="editor-frame"] iframe.ed-app').getByText("From the company kit");
  await expect(shown.first()).toBeVisible({ timeout: 60_000 });
  // What was drawn is the package's own, imported from it.
  const read = await page.evaluate(() => fetch("/api/library").then((r) => r.json()) as Promise<{ parts: Array<{ name: string; places: string[] }> }>);
  const places = read.parts.find((p) => p.name === "Ribbon")!.places.map((p) => p.replace(/(:\d+){2}$/, ""));
  expect(places).toHaveLength(2);
  const added = places.find((p) => p !== "src/settings/SettingsPage.tsx")!;
  expect(readFileSync(join(designDir(app), added), "utf8")).toContain('from "@acme/ui"');
});
