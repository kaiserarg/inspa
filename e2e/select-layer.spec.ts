// Select layer on examples/ledgerly with an overlay put over a button: the right-click menu lists everything at the
// point, front first; pointing at a row outlines it on the page, a click or the arrow keys pick it, and a long list
// scrolls. Run with Inspa's Vite plugin, and again without it (the app behind inspa's proxy).
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { designDir, killTree, makeDemoCopy, product, removeDir, seedWorkspace, startInspa } from "./helpers";

const WORKSPACE = {
  schemaVersion: 2,
  screens: [{ id: "s1", route: "/invoices", label: "Invoices", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 }],
  sections: [],
  flows: [],
};
const BUTTON = "<Button>New invoice</Button>";
/** Boxes round the button, so the list is longer than the menu shows at once. */
const AROUND = 12;
const COVERED = `${'<div style={{ width: "fit-content" }}>'.repeat(AROUND)}<div style={{ position: "relative" }}>${BUTTON}<div className="cover" style={{ position: "absolute", inset: 0 }} /></div>${"</div>".repeat(AROUND)}`;

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

/** Starts the app's own dev server, for inspa to open through its proxy. */
async function startVite(app: string): Promise<{ child: ChildProcess; url: string }> {
  const port = await freePort();
  const child = spawn(
    process.execPath,
    [join(product, "node_modules", "vite", "bin", "vite.js"), "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      cwd: app,
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  await new Promise<void>((resolve, reject) => {
    let out = "";
    const timer = setTimeout(() => reject(new Error(`vite did not start in 60s:\n${out}`)), 60_000);
    const on = (b: Buffer) => {
      out += b.toString();
      if (/Local:\s+http/.test(out)) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout!.on("data", on);
    child.stderr!.on("data", on);
  });
  return { child, url: `http://127.0.0.1:${port}` };
}

for (const plugin of [true, false]) {
  test.describe(plugin ? "with the plugin" : "without the plugin", () => {
    let app = "";
    let inspa: ChildProcess | undefined;
    let vite: ChildProcess | undefined;
    let baseUrl = "";

    test.beforeAll(async () => {
      test.setTimeout(120_000);
      app = makeDemoCopy(".e2e-select-layer-");
      seedWorkspace(app, WORKSPACE);
      const page = join(designDir(app), "src/billing/InvoicesPage.tsx");
      const code = readFileSync(page, "utf8");
      expect(code).toContain(BUTTON);
      writeFileSync(page, code.replace(BUTTON, COVERED));
      let args: string[] = [];
      if (!plugin) {
        const file = join(app, "vite.config.ts");
        const config = readFileSync(file, "utf8")
          .replace(/^import inspa from "@inspa\/vite-plugin";\r?\n/m, "")
          .replace(/inspa\(\{[^\n]*?\}\), /, "");
        expect(config).not.toContain("inspa(");
        writeFileSync(file, config);
        const dev = await startVite(app);
        vite = dev.child;
        args = ["--url", dev.url, "--proxy"];
      }
      const started = await startInspa(app, {}, { args });
      inspa = started.child;
      baseUrl = started.url;
    });

    test.afterAll(async () => {
      if (inspa) await killTree(inspa);
      if (vite && vite.exitCode === null) await killTree(vite);
      if (app) await removeDir(app);
      expect(app && existsSync(app), `demo copy ${app} should be removed`).toBeFalsy();
    });

    /** Opens the page and right-clicks the middle of the cover, once the overlay knows what is there. */
    async function rightClickCover(page: Page) {
      await page.setViewportSize({ width: 1600, height: 1000 });
      await page.goto(new URL("/", baseUrl).toString());
      await expect(page.locator('[data-frame="s1"] iframe.ed-app')).toHaveAttribute("data-loaded", "", { timeout: 60_000 });
      await page.keyboard.press("e");
      const cover = page.frameLocator('[data-frame="s1"] iframe.ed-app').locator(".cover");
      await expect(cover).toBeAttached({ timeout: 60_000 });
      let point: [number, number] = [0, 0];
      await expect(async () => {
        const f = await page.locator('[data-frame="s1"] iframe.ed-app').evaluate((el: HTMLIFrameElement) => {
          const r = el.getBoundingClientRect();
          return { x: r.left, y: r.top, k: r.width / el.offsetWidth };
        });
        const b = await cover.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
        point = [f.x + b.x * f.k, f.y + b.y * f.k];
        await page.mouse.move(point[0] + 3, point[1]);
        await page.mouse.move(...point);
        await expect(page.getByTestId("editor-hover")).toBeVisible({ timeout: 1000 });
      }).toPass({ timeout: 30_000 });
      await page.mouse.click(...point, { button: "right" });
      await expect(page.getByTestId("editor-context-menu")).toBeVisible();
    }

    test("pointing outlines a layer and a click picks what is covered", async ({ page }) => {
      await rightClickCover(page);
      await page.getByRole("menuitem", { name: /^Select layer/ }).hover();
      const rows = page.getByTestId("editor-context-submenu").getByRole("menuitem");
      // The front one first, then what is around it.
      await expect(rows.nth(0)).toHaveText("Box");
      await expect(rows.nth(1)).toHaveText("Button");
      await expect(rows.nth(2)).toHaveText("Box");
      await rows.nth(1).hover();
      const hover = page.getByTestId("editor-hover");
      await expect(hover).toBeVisible();
      await expect(hover).toHaveAttribute("data-name", "Button");
      await rows.nth(1).click();
      await expect(page.getByTestId("editor-context-menu")).toHaveCount(0);
      await expect(page.getByTestId("editor-sel")).toHaveAttribute("data-name", "Button");
    });

    test("the arrow keys walk the list, which scrolls, and ↵ picks", async ({ page }) => {
      await rightClickCover(page);
      const select = page.getByRole("menuitem", { name: /^Select layer/ });
      for (let i = 0; i < 8 && (await select.getAttribute("data-highlighted")) === null; i++) await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowRight");
      const list = page.getByTestId("editor-context-submenu");
      const rows = list.getByRole("menuitem");
      await expect(rows.nth(0)).toHaveAttribute("data-highlighted", "");
      expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      const box = (await list.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(1000);
      // Up from the first wraps to the last, which scrolls into view.
      await page.keyboard.press("ArrowUp");
      await expect(rows.last()).toHaveAttribute("data-highlighted", "");
      await expect(rows.last()).toBeInViewport();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await expect(rows.nth(1)).toHaveAttribute("data-highlighted", "");
      await expect(page.getByTestId("editor-hover")).toHaveAttribute("data-name", "Button");
      // Left goes back to the menu, right in again.
      await page.keyboard.press("ArrowLeft");
      await expect(list).toHaveCount(0);
      await expect(page.getByTestId("editor-hover")).toBeHidden();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowDown");
      // The highlighted row can be seen: the list has no gliding highlight of its own.
      await expect(rows.nth(1)).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await page.screenshot({ path: test.info().outputPath("select-layer.png") });
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("editor-sel")).toHaveAttribute("data-name", "Button");
    });
  });
}
