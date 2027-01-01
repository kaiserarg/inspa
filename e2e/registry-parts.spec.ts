// Parts of a library added by its link that the project hasn't got: they show in Assets under the library's name, and
// dragging one onto a page (or Add to a page) asks the first time, copies it in and writes it there as one step. On a
// copy of examples/ledgerly, and on a Next.js app without Inspa's build plugin. The registry is a file of answers.
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { designDir, git, killTree, libraryUrl, makeDemoCopy, openDesign, product, removeDir, seedWorkspace, startInspa } from "./helpers";

test.setTimeout(240_000);

const PARTS = "https://parts.example/r";
const part = (name: string, title: string, text: string) => ({
  name,
  title,
  type: "registry:ui",
  description: `Says ${text}`,
  files: [{ path: `${name}.tsx`, type: "registry:ui", content: `export const ${title} = () => <p>${text}</p>;\n` }],
});
const SHINE = part("shine", "Shine", "Shine is here");
const GLOW = part("glow", "Glow", "Glow is here");
const ANSWERS = {
  [`${PARTS}/registry.json`]: { name: "parts", homepage: "https://parts.example", items: [SHINE, GLOW] },
  [`${PARTS}/shine.json`]: SHINE,
  [`${PARTS}/glow.json`]: GLOW,
};

const undo = (page: Page) =>
  page.evaluate(() => fetch("/api/session/undo", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.status));
const middle = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

const APPS = [
  { on: "a Vite app", src: "src/", route: "/invoices", make: () => makeDemoCopy(".e2e-registry-parts-"), designFirst: false },
  {
    on: "a Next.js app without the plugin",
    src: "",
    route: "/",
    make: () => {
      const app = makeDemoCopy(".e2e-registry-next-", join(product, "e2e", "fixtures", "next-app-routes"));
      // Turbopack looks for packages no higher than this, and the copy's are the repository's.
      writeFileSync(join(app, "next.config.mjs"), `export default { outputFileTracingRoot: ${JSON.stringify(product)} };\n`);
      const pkg = join(app, "package.json");
      writeFileSync(pkg, readFileSync(pkg, "utf8").replace("next dev", "next dev --turbopack"));
      return app;
    },
    designFirst: true,
  },
];

for (const { on, src, route, make, designFirst } of APPS) {
  test.describe(`on ${on}`, () => {
    let app = "";
    let registry = "";
    let inspa: ChildProcess | undefined;
    let baseUrl = "";
    const file = (name: string) => join(designDir(app), `${src}components/ui/${name}.tsx`);

    test.beforeAll(async () => {
      test.setTimeout(180_000);
      app = make();
      registry = join(app, "..", `${basename(app)}.registry.json`);
      writeFileSync(registry, JSON.stringify(ANSWERS));
      const settings = { registries: { "@parts": { title: "Parts", url: `${PARTS}/{name}.json` } } };
      seedWorkspace(app, {
        schemaVersion: 2,
        screens: [{ id: "s1", route, label: "Page", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 }],
        sections: [],
        flows: [],
      });
      // A design starts from the last commit, so the library has to be in it.
      mkdirSync(join(app, "inspa"), { recursive: true });
      writeFileSync(join(app, "inspa", "library.json"), JSON.stringify(settings));
      git(app, "add", "-A");
      git(app, "commit", "-qm", "a library added by its link", "--no-gpg-sign");
      const started = await startInspa(app, { INSPA_REGISTRY_STAND_IN: registry });
      inspa = started.child;
      baseUrl = designFirst ? await openDesign(started.url) : started.url;
    });
    test.afterAll(async () => {
      if (inspa) await killTree(inspa);
      if (registry) rmSync(registry, { force: true });
      if (app) await removeDir(app);
    });

    test("a part that isn't in the project is dragged onto a page, asked about once, and one undo takes both back", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript(() => localStorage.setItem("inspa.editor.welcomed", "1"));
      await page.goto(baseUrl);
      const frame = page.getByTestId("editor-frame");
      await expect(frame).toHaveCount(1, { timeout: 60_000 });
      const shown = frame.locator("iframe.ed-app").contentFrame();
      await expect(shown.locator("h1").first()).toBeVisible({ timeout: 120_000 });
      await page.keyboard.press("ControlOrMeta+3");
      const panel = page.getByTestId("editor-panel");
      const tile = (name: string) => panel.locator(`.ed-lib-tile[data-name="${name}"]`);
      await expect(tile("shine")).toContainText("Not in your project yet", { timeout: 60_000 });
      await expect(panel.locator(".ed-lib-tiles > h3", { hasText: "Parts" })).toBeVisible();

      const ask = page.getByTestId("library-ask");
      const drag = async (name: string) => {
        // Alone in the list, it stays put while the other parts are drawn.
        await panel.getByTestId("assets-search").fill(name);
        const from = await middle(tile(name));
        const to = await middle(frame);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + 40, from.y + 10, { steps: 4 });
        await page.mouse.move(to.x, to.y, { steps: 8 });
        await expect(page.locator(".ed-ld > [data-on]").first()).toBeVisible({ timeout: 30_000 });
        await page.mouse.up();
      };

      await drag("shine");
      await expect(ask).toContainText(`Copies ${src}components/ui/shine.tsx`, { timeout: 30_000 });
      await page.getByTestId("library-ask-cancel").click();
      await expect(ask).toHaveCount(0);
      await expect(shown.getByText("Shine is here")).toHaveCount(0);
      expect(existsSync(file("shine"))).toBe(false);

      await drag("shine");
      await page.getByTestId("library-ask-add").click({ timeout: 30_000 });
      await expect(page.getByTestId("library-note")).toContainText("Added Shine", { timeout: 60_000 });
      await expect(shown.getByText("Shine is here").first()).toBeVisible({ timeout: 60_000 });
      expect(existsSync(file("shine"))).toBe(true);
      expect(await undo(page)).toBe(200);
      await expect(shown.getByText("Shine is here")).toHaveCount(0, { timeout: 60_000 });
      expect(existsSync(file("shine"))).toBe(false);

      // The second part of the same library, by its details: no box.
      await panel.getByTestId("assets-search").fill("");
      await tile("glow").click();
      await page.getByTestId("assets-put").click();
      const to = await middle(frame);
      await page.mouse.move(to.x - 40, to.y - 40);
      await page.mouse.move(to.x, to.y, { steps: 4 });
      await expect(page.locator(".ed-ld > [data-on]").first()).toBeVisible({ timeout: 30_000 });
      await page.mouse.click(to.x, to.y);
      await expect(page.getByTestId("library-note")).toContainText("Added Glow", { timeout: 60_000 });
      await expect(ask).toHaveCount(0);
      await expect(shown.getByText("Glow is here").first()).toBeVisible({ timeout: 60_000 });
      // Glow is in the project now; Shine was taken out again by undo, so it alone is still offered.
      await expect(panel.locator(".ed-as-remote")).toHaveCount(1, { timeout: 60_000 });

      // The Library lists it under its library too, and adds it without putting it anywhere.
      await page.goto(libraryUrl(baseUrl));
      const card = page.locator('[data-testid="library-group-card"][data-id="@parts"]');
      await card.getByRole("button", { name: /more to add/ }).click({ timeout: 60_000 });
      await page.getByTestId("library-missing").getByRole("button", { name: "Add Shine" }).click();
      await expect(page.getByTestId("library-component")).toBeVisible({ timeout: 60_000 });
    });
  });
}
