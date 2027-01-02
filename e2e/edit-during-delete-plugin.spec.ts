// In an app with the build plugin the server takes a place in the code (`file:line:column`) as it is, and a delete or a
// duplicate gives the places below it to other elements: what is moved or restyled while that is still being written is left as it
// was, and so is the element that is at its place by then. Without the plugin the server refuses these itself.
import type { ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { designDir, git, killTree, makeDemoCopy, product, removeDir, seedWorkspace, startInspa } from "./helpers";

const FILE = "src/screens/HomePage.tsx";
const PAGE = (words: string[]) => `export function HomePage() {
  return (
    <section>
${words.map((w) => `      <p style={{ fontSize: 20 }}>${w}</p>\n`).join("")}    </section>
  );
}
`;
const WORDS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];

test.setTimeout(240_000);

let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";

test.beforeAll(async () => {
  app = makeDemoCopy(".e2e-edit-during-delete-", join(product, "e2e", "fixtures", "react-router-app"));
  writeFileSync(join(app, FILE), PAGE(WORDS));
  const config = join(app, "vite.config.mjs");
  const plain = readFileSync(config, "utf8");
  writeFileSync(config, `import inspa from "@inspa/vite-plugin";\n${plain.replace("[react()]", "[react(), inspa()]")}`);
  git(app, "add", "-A");
  git(app, "commit", "-qm", "A page of rows", "--no-gpg-sign");
  seedWorkspace(app, { schemaVersion: 1, screens: [{ id: "s1", route: "/", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 }] });
  const started = await startInspa(app);
  inspa = started.child;
  baseUrl = started.url;
  expect(started.log(), "the app should be opened directly, not through inspa's proxy").not.toMatch(/through the Inspa proxy/);
});
test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
});

const inPage = (page: Page) => page.frameLocator('[data-frame="s1"] iframe.ed-app');
const code = () => readFileSync(join(designDir(app), FILE), "utf8");

/** Ctrl-clicks the element that says `word`, and waits until it is the one picked. */
async function pick(page: Page, word: string) {
  await expect(async () => {
    const f = await page.locator('[data-frame="s1"] iframe.ed-app').evaluate((i: HTMLIFrameElement) => {
      const r = i.getBoundingClientRect();
      return { x: r.left, y: r.top, k: r.width / i.offsetWidth };
    });
    const b = await inPage(page)
      .getByText(word, { exact: true })
      .evaluate((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height };
      });
    const [x, y] = [f.x + b.x * f.k, f.y + b.y * f.k];
    await page.mouse.move(x + 2, y);
    await page.mouse.move(x, y);
    await page.keyboard.down("Control");
    await page.mouse.click(x, y);
    await page.keyboard.up("Control");
    const sel = await page.getByTestId("editor-sel").boundingBox({ timeout: 500 });
    expect(Math.abs(sel!.y + sel!.height / 2 - y)).toBeLessThan(b.h * f.k * 0.5);
  }).toPass({ timeout: 30_000 });
}

test("what is moved or restyled while a delete or a duplicate above it is being written changes no other element", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("inspa.editor.welcomed", "1"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(baseUrl);
  await expect(page.locator('[data-frame="s1"] iframe.ed-app')).toHaveAttribute("data-loaded", "", { timeout: 90_000 });
  await expect(inPage(page).getByText("One", { exact: true })).toHaveAttribute("data-inspa-src", /:\d+:\d+$/, { timeout: 60_000 });
  await page.keyboard.press("e");

  /** Deletes or duplicates `word`, and makes `edit` to `next` while the server hasn't been asked for that yet. */
  const during = async (word: string, next: string, edit: () => Promise<void>, key = "Delete") => {
    let go = () => {};
    const held = new Promise<void>((r) => (go = r));
    await page.route("**/api/structure", async (route) => (await held, route.continue()), { times: 1 });
    await pick(page, word);
    const asked = page.waitForRequest("**/api/structure");
    await page.keyboard.press(key);
    await asked;
    await pick(page, next);
    await edit();
    go();
    await expect(inPage(page).getByText(word, { exact: true })).toHaveCount(key === "Delete" ? 0 : 2, { timeout: 90_000 });
  };

  await test.step("moved", async () => {
    await during("Two", "Three", () => page.keyboard.press("Control+ArrowDown"));
    await expect(page.getByText(/Couldn't move: The page has just changed/).first()).toBeVisible();
    expect(code()).toBe(PAGE(WORDS.filter((w) => w !== "Two")));
  });

  await test.step("restyled", async () => {
    await during("Six", "Seven", async () => {
      const size = page.getByTestId("editor-field-size").locator("input");
      await size.fill("31");
      await size.press("Enter");
    });
    await expect(page.getByText(/Couldn't save the change. The page has just changed/).first()).toBeVisible();
    expect(code()).toBe(PAGE(WORDS.filter((w) => w !== "Two" && w !== "Six")));
  });

  await test.step("moved below a duplicate", async () => {
    await expect(page.getByText(/Couldn't move/)).toHaveCount(0, { timeout: 30_000 });
    await during("Three", "Four", () => page.keyboard.press("Control+ArrowDown"), "Control+d");
    await expect(page.getByText(/Couldn't move: The page has just changed/).first()).toBeVisible();
    expect(code()).toBe(PAGE(["One", "Three", "Three", "Four", "Five", "Seven", "Eight"]));
  });

  await test.step("duplicated twice at once: nothing moved that element, so both are written", async () => {
    await pick(page, "Eight");
    await page.keyboard.press("Control+d");
    await page.keyboard.press("Control+d");
    await expect(inPage(page).getByText("Eight", { exact: true })).toHaveCount(3, { timeout: 90_000 });
    expect(code()).toBe(PAGE(["One", "Three", "Three", "Four", "Five", "Seven", "Eight", "Eight", "Eight"]));
  });
});
