// Hover, pressed and focus by hand: on ledgerly with a button styled by a CSS module and one by Tailwind 4, with the
// build plugin and without it. Picking a state holds the page in it; a fill, corners or opacity typed then is written
// for that state only, marked, and taken back; one undo each; leaving the element lets the state go.
import type { ChildProcess } from "node:child_process";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { designDir, killTree, makeDemoCopy, removeDir, seedWorkspace, startInspa } from "./helpers";

const MODULE_CSS = "src/states/ModuleButton.module.css";
const TW_TSX = "src/states/TailwindButton.tsx";
const IFRAME = `[data-frame="s1"] iframe.ed-app`;

function addFixtures(dir: string, plugin: boolean) {
  const w = (f: string, text: string) => writeFileSync(join(designDir(dir), f), text);
  const r = (f: string) => readFileSync(join(designDir(dir), f), "utf8");
  mkdirSync(join(dir, "src/states"), { recursive: true });
  w(
    "src/states/ModuleButton.tsx",
    `import styles from "./ModuleButton.module.css";\n\nexport function ModuleButton() {\n  return (\n    <button type="button" className={styles.cta} data-demo="module">\n      Module button\n    </button>\n  );\n}\n`,
  );
  w(MODULE_CSS, `.cta {\n  padding: 8px 16px;\n  border: 0;\n  border-radius: 8px;\n  background-color: #e7e5df;\n}\n`);
  w(
    TW_TSX,
    `export function TailwindButton() {\n  return (\n    <button type="button" className="rounded-md bg-blue-600 px-4 py-2 text-white" data-demo="tailwind">\n      Tailwind button\n    </button>\n  );\n}\n`,
  );
  w("src/states/tailwind.css", `@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n`);
  w("src/main.tsx", r("src/main.tsx").replace(`import "./tokens.css";`, `import "./tokens.css";\nimport "./states/tailwind.css";`));
  const mainOpen = `<main className="app__main">`;
  expect(r("src/App.tsx")).toContain(mainOpen);
  w(
    "src/App.tsx",
    `import { ModuleButton } from "./states/ModuleButton.js";\nimport { TailwindButton } from "./states/TailwindButton.js";\n${r("src/App.tsx").replace(
      mainOpen,
      `${mainOpen}\n        <div style={{ display: "flex", gap: 12, padding: "16px 0" }}>\n          <ModuleButton />\n          <TailwindButton />\n        </div>`,
    )}`,
  );
  let vite = `import tailwindcss from "@tailwindcss/vite";\n${r("vite.config.ts").replace("plugins: [react(), ", "plugins: [tailwindcss(), react(), ")}`;
  if (!plugin) vite = vite.replace(/inspa\(\{ dataStates:.*?\}\), /, "").replace(`import inspa from "@inspa/vite-plugin";\n`, "");
  expect(vite.includes("inspa(")).toBe(plugin);
  w("vite.config.ts", vite);
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid", ...args], { cwd: dir });
  git("add", "-A");
  git("commit", "-q", "-m", "state fixtures", "--no-gpg-sign");
}

const frameEl = (page: Page, demo: string) => page.frameLocator(IFRAME).locator(`[data-demo=${demo}]`);
const look = (page: Page, demo: string) =>
  frameEl(page, demo).evaluate((el) => {
    const cs = getComputedStyle(el);
    return { fill: cs.backgroundColor, radius: cs.borderTopLeftRadius, opacity: cs.opacity, width: cs.borderTopWidth, shadow: cs.boxShadow };
  });

const select = (page: Page, demo: "module" | "tailwind", name: RegExp) => selectElement(page, frameEl(page, demo), name);

async function selectElement(page: Page, element: Locator, name: RegExp) {
  await expect(async () => {
    const f = await page.locator(IFRAME).evaluate((el: HTMLIFrameElement) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, k: r.width / el.offsetWidth };
    });
    const r = await element.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return { x: b.left + 6, y: b.top + 6 };
    });
    await page.mouse.move(5, 5);
    await page.mouse.move(f.x + r.x * f.k, f.y + r.y * f.k);
    await expect(page.getByTestId("editor-hover")).toHaveAttribute("data-name", name, { timeout: 1000 });
  }).toPass({ timeout: 60_000 });
  await page.mouse.down();
  await page.mouse.up();
}

async function type(page: Page, field: string, value: string) {
  const input = page.getByTestId(`editor-field-${field}`).locator("input").first();
  await input.fill(value);
  await input.press("Enter");
}

const pick = (page: Page, state: string) => page.getByTestId("editor-design-states").locator(`[data-id=${state}]`).click();

for (const plugin of [true, false]) {
  test.describe(plugin ? "with the build plugin" : "without the build plugin", () => {
    let app = "";
    let inspa: ChildProcess | undefined;
    let baseUrl = "";

    test.beforeAll(async () => {
      test.setTimeout(180_000);
      app = makeDemoCopy(".e2e-editor-states-");
      addFixtures(app, plugin);
      seedWorkspace(app, { schemaVersion: 1, screens: [{ id: "s1", route: "/", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 }] });
      const started = await startInspa(app);
      inspa = started.child;
      baseUrl = started.url;
    });
    test.afterAll(async () => {
      if (inspa) await killTree(inspa);
      if (app) await removeDir(app);
    });

    const read = (f: string) => () => readFileSync(join(designDir(app), f), "utf8");
    async function open(page: Page) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(new URL("/", baseUrl).toString());
      await expect(page.getByTestId("editor")).toBeVisible({ timeout: 60_000 });
      await expect(page.locator(IFRAME)).toHaveAttribute("data-loaded", "", { timeout: 60_000 });
      await page.keyboard.press("e");
      await expect(frameEl(page, "tailwind")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId("editor-overlay")).toHaveAttribute("data-boxes", /[1-9]/, { timeout: 60_000 });
    }

    for (const [demo, name, file, written] of [
      ["module", /^(ModuleButton|button)$/, MODULE_CSS, /\.cta:hover \{[^}]*background-color: #112233;/],
      ["tailwind", /^(TailwindButton|button)$/, TW_TSX, /hover:bg-\[#112233\]/],
    ] as const) {
      test(`a ${demo} button's hover and pressed looks are changed, marked and taken back`, async ({ page }, info) => {
        test.setTimeout(420_000);
        await open(page);
        await select(page, demo, name);
        const text = read(file);
        const before = text();
        await expect(page.getByTestId("editor-design-states")).toBeVisible({ timeout: 60_000 });
        const rest = await look(page, demo);

        // The first change is shown by an app of its own. Its page can take long to draw, and the state stays picked.
        await page.route("**/src/main.tsx*", async (route) => {
          await new Promise((r) => setTimeout(r, 1500));
          await route.continue();
        });
        await pick(page, "hover");
        await expect(page.getByTestId("editor-design-state-note")).toContainText("hover only");
        await expect(page.locator(".ed-state-off > [inert]").filter({ hasText: "Layout" }).first()).toBeVisible();
        await type(page, "fill", "#112233");
        await expect.poll(text, { timeout: 60_000 }).toMatch(written);
        await expect.poll(async () => (await look(page, demo)).fill, { timeout: 60_000 }).toBe("rgb(17, 34, 51)");
        await expect(page.getByTestId("editor-state-own-background-color").first()).toBeVisible({ timeout: 30_000 });
        await page.screenshot({ path: info.outputPath(`${demo}-hover.png`) });

        // Back at rest it looks as it did.
        await pick(page, "default");
        await expect.poll(async () => (await look(page, demo)).fill, { timeout: 30_000 }).toBe(rest.fill);

        // Pressed has its own, and taking it back leaves hover's.
        await pick(page, "active");
        const hovered = text();
        await type(page, "fill", "#445566");
        await expect.poll(text, { timeout: 60_000 }).not.toBe(hovered);
        await page.getByTestId("editor-state-own-background-color").first().click({ timeout: 30_000 });
        await expect.poll(text, { timeout: 60_000 }).toBe(hovered);

        // One undo each: the take-back, the pressed fill, the hover fill.
        await pick(page, "default");
        await page.mouse.move(5, 5);
        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(text, { timeout: 60_000 }).not.toBe(hovered);
        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(text, { timeout: 60_000 }).toBe(hovered);
        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(text, { timeout: 60_000 }).toBe(before);
      });
    }

    test("the fill of a button with variants is changed where its variant sets it, and shows", async ({ page }) => {
      test.setTimeout(420_000);
      await open(page);
      const button = page.frameLocator(IFRAME).getByRole("button", { name: "New invoice" });
      const fill = () => button.evaluate((el) => getComputedStyle(el).backgroundColor);
      const css = read("src/components/Button.css");
      const before = css();
      const secondary = /\.btn--secondary:hover \{[^}]*\}/.exec(before)![0];
      await selectElement(page, button, /^(Button|button)$/);
      await expect(page.getByTestId("editor-design-states")).toBeVisible({ timeout: 60_000 });
      const rest = await fill();

      await pick(page, "hover");
      await type(page, "fill", "#112233");
      await expect.poll(css, { timeout: 60_000 }).toMatch(/\.btn--primary:hover \{[^}]*background: #112233;/);
      await expect.poll(fill, { timeout: 60_000 }).toBe("rgb(17, 34, 51)");
      expect(css()).toContain(secondary);
      const hovered = css();

      // Pressed shows its own over the hover look, and taking it back leaves that.
      await pick(page, "active");
      await type(page, "fill", "#445566");
      await expect.poll(fill, { timeout: 60_000 }).toBe("rgb(68, 85, 102)");
      await page.getByTestId("editor-state-own-background-color").first().click({ timeout: 30_000 });
      await expect.poll(css, { timeout: 60_000 }).toBe(hovered);

      await pick(page, "default");
      await expect.poll(fill, { timeout: 30_000 }).toBe(rest);
      await page.mouse.move(5, 5);
      for (const step of [(t: string) => t !== hovered, (t: string) => t === hovered, (t: string) => t === before]) {
        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(() => step(css()), { timeout: 60_000 }).toBe(true);
      }
    });

    test("a border only in a state is offered as an inside line, and leaving the element lets the state go", async ({ page }) => {
      test.setTimeout(420_000);
      await open(page);
      await select(page, "module", /^(ModuleButton|button)$/);
      const css = read(MODULE_CSS);
      await pick(page, "focusVisible");
      await expect(frameEl(page, "module")).toHaveAttribute("data-inspa-force", "focus-visible", { timeout: 30_000 });
      await page.getByTestId("editor-design-stroke-add").click();
      await expect(page.getByTestId("editor-design-state-border")).toContainText("moves what is around it");
      await page.getByTestId("editor-design-inside-line").click();
      await expect.poll(css, { timeout: 60_000 }).toMatch(/\.cta:focus-visible \{[^}]*box-shadow: inset 0 0 0 1px/);
      // A hot update gives the class another name, and the button has no style until it is drawn with that one.
      await expect
        .poll(async () => (({ width, shadow }) => ({ width, inside: /inset/.test(shadow) }))(await look(page, "module")), { timeout: 60_000 })
        .toEqual({ width: "0px", inside: true });

      // Another element: the first is let go.
      await select(page, "tailwind", /^(TailwindButton|button)$/);
      await expect(frameEl(page, "module")).not.toHaveAttribute("data-inspa-force", /.*/);
      await expect(page.getByTestId("editor-design-state-note")).toHaveCount(0);
    });
  });
}
