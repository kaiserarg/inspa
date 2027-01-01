// The Mac app's menu bar, as far as a browser can show it: the window and the canvas in its tab, told apart by origin,
// say what can be used and answer what is chosen. The menu itself is tried on a Mac (.github/workflows/desktop.yml).
import { realpathSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { makeDemoCopy, removeDir } from "./helpers.js";
import { startLauncher, tabInFront, type E2eLauncher } from "./launcher-helpers.js";

interface Said {
  tab: boolean;
  editor: boolean;
  undo: boolean;
  text: boolean;
  recent: { path: string; name: string }[];
}
type MenuWindow = Window & { __said?: Said[]; __inspaMenu?: (ask: string, path?: string) => void };

let launcher: E2eLauncher;
let project = "";

test.beforeAll(async () => {
  project = realpathSync(makeDemoCopy(".e2e-mac-menu-"));
  launcher = await startLauncher();
});
test.afterAll(async () => {
  await launcher?.close();
  await removeDir(project);
});

const said = (page: Page) => page.evaluate(() => (window as MenuWindow).__said?.at(-1));
const choose = (page: Page, ask: string, path?: string) => page.evaluate(([a, p]) => (window as MenuWindow).__inspaMenu!(a!, p), [ask, path] as const);

test("each item of the Mac's menu bar does its thing on Home and in a tab", async ({ page }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(30_000);
  await page.addInitScript((folder) => {
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
    const win = window as MenuWindow & { __TAURI__?: object };
    win.__TAURI__ = {
      core: {
        invoke: async (cmd: string, args: { state: Said }) => {
          if (cmd === "menu_state") (win.__said ??= []).push(args.state);
          // The computer's folder dialog, answered.
          return cmd === "plugin:dialog|open" ? folder : null;
        },
      },
    };
  }, project);
  await page.goto(launcher.url);
  await expect.poll(() => said(page)).toMatchObject({ tab: false, editor: false, undo: false, text: false });
  await choose(page, "settings");
  await expect(page.getByTestId("settings")).toBeVisible();
  await choose(page, "report");
  await expect(page.getByTestId("report")).toBeVisible();
  await page.getByTestId("report-message").focus();
  await expect.poll(() => said(page)).toMatchObject({ text: true });
  await page.keyboard.press("Escape");

  await choose(page, "open");
  const canvas = tabInFront(page).contentFrame();
  await expect(canvas.getByTestId("editor-frame").first()).toBeVisible({ timeout: 180_000 });
  await expect.poll(() => said(page)).toMatchObject({ tab: true, editor: true, undo: true, text: false });
  await expect.poll(async () => (await said(page))!.recent.map((p) => p.path)).toContain(project);

  await choose(page, "shortcuts");
  await expect(canvas.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await choose(page, "settings");
  await expect(canvas.getByTestId("settings")).toBeVisible();
  await page.keyboard.press("Escape");
  await choose(page, "report");
  await expect(canvas.getByTestId("report")).toBeVisible();
  await canvas.getByTestId("report-message").focus();
  await expect.poll(() => said(page)).toMatchObject({ text: true });
  await page.keyboard.press("Escape");

  await choose(page, "home");
  await expect(page.getByTestId("tab-home")).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => said(page)).toMatchObject({ tab: false });
  await choose(page, "recent", project);
  await expect(page.getByTestId("tab")).toHaveAttribute("aria-selected", "true");
  await choose(page, "close-tab");
  await expect(page.getByTestId("tab")).toHaveCount(0);
});
