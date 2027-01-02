// An element picked while a delete is still being written keeps the selection when the page draws the delete, in an app
// without the build plugin: the delete takes one of its kind away and moves the lines under it.
import type { ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { designDir, git, killTree, makeDemoCopy, openDesign, product, removeDir, seedWorkspace, startInspa } from "./helpers";

const FILE = "src/screens/HomePage.tsx";
const WORDS = ["One", "Two", "Three", "Four", "Five"];

let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";

test.beforeEach(async () => {
  test.setTimeout(120_000);
  app = makeDemoCopy(".e2e-pick-during-delete-", join(product, "e2e", "fixtures", "react-router-app"));
  const words = WORDS.map((w) => `      <p>${w}</p>`).join("\n");
  writeFileSync(join(app, FILE), `/** The index route (/). */\nexport function HomePage() {\n  return (\n    <section>\n${words}\n    </section>\n  );\n}\n`);
  git(app, "commit", "-qam", "words", "--no-gpg-sign");
  seedWorkspace(app);
  const started = await startInspa(app);
  inspa = started.child;
  baseUrl = await openDesign(started.url);
});
test.afterEach(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
});

const inApp = (page: Page) => page.locator("[data-frame] iframe.ed-app").first().contentFrame();

/** Clicks the paragraph `word` as a person does, with ⌘/Ctrl for the element itself. */
async function pick(page: Page, word: string) {
  const f = await page
    .locator("[data-frame] iframe.ed-app")
    .first()
    .evaluate((el: HTMLIFrameElement) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, k: r.width / el.offsetWidth };
    });
  const b = await inApp(page)
    .getByText(word, { exact: true })
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + 10, y: r.top + r.height / 2 };
    });
  await page.keyboard.down("Control");
  await page.mouse.click(f.x + b.x * f.k, f.y + b.y * f.k);
  await page.keyboard.up("Control");
}

/** The words the selection's ring is around; null: nothing is selected. */
async function ringed(page: Page): Promise<string | null> {
  const ring = await page
    .getByTestId("editor-sel")
    .first()
    .boundingBox({ timeout: 500 })
    .catch(() => null);
  if (!ring) return null;
  return page
    .locator("[data-frame] iframe.ed-app")
    .first()
    .evaluate(
      (el: HTMLIFrameElement, y) => ({ y: ((y - el.getBoundingClientRect().top) * el.offsetWidth) / el.getBoundingClientRect().width }),
      ring.y + ring.height / 2,
    )
    .then(({ y }) =>
      inApp(page)
        .locator("p")
        .evaluateAll((all, at) => {
          const on = all.find((p) => p.getBoundingClientRect().top <= at && p.getBoundingClientRect().bottom >= at);
          return on?.textContent ?? "";
        }, y),
    );
}

/** What the code says is on the page, in order. */
const written = () => [...readFileSync(join(designDir(app), FILE), "utf8").matchAll(/<p>(\w+)<\/p>/g)].map((m) => m[1]);
const isStructure = (r: { url(): string }) => new URL(r.url()).pathname === "/api/structure";

/** Opens the page, in Design. */
async function open(page: Page) {
  await page.addInitScript(() => localStorage.setItem("inspa.editor.welcomed", "1"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(baseUrl);
  await expect(inApp(page).getByText("Four", { exact: true })).toHaveAttribute("data-inspa-src", /:\d+:\d+$/, { timeout: 120_000 });
  await page.keyboard.press("e");
}

// "before": the page draws the delete after its answer, as it mostly does. "after": it draws it while the answer is on its way.
for (const late of ["before", "after"] as const)
  test(`the element picked while a delete above it is written stays selected, answered ${late} the page draws it`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.route("**/api/structure", async (route) => {
      // Time to pick another element while the page is as it was.
      await new Promise((done) => setTimeout(done, 2000));
      const response = await route.fetch();
      if (late === "after") await new Promise((done) => setTimeout(done, 3000));
      await route.fulfill({ response });
    });
    await open(page);

    await pick(page, "Two");
    await expect.poll(() => ringed(page)).toBe("Two");
    const answered = page.waitForResponse(isStructure);
    await page.keyboard.press("Delete");
    await pick(page, "Four");
    await expect.poll(() => ringed(page)).toBe("Four");
    if (late === "before") expect((await answered).status()).toBe(200);
    await expect(inApp(page).getByText("Two", { exact: true })).toHaveCount(0, { timeout: 30_000 });
    // The boxes with the delete drawn in them come just after it: the ring goes along with its element.
    await expect.poll(() => ringed(page)).toBe("Four");
    expect((await answered).status()).toBe(200);
    expect(written()).toEqual(["One", "Three", "Four", "Five"]);

    // And it is what the next edit is made on.
    await expect.poll(() => ringed(page)).toBe("Four");
    await page.keyboard.press("Delete");
    await expect(inApp(page).getByText("Four", { exact: true })).toHaveCount(0, { timeout: 30_000 });
    expect(written()).toEqual(["One", "Three", "Five"]);
    await expect(page.getByTestId("editor-sel")).toHaveCount(0);
  });

test("a second element deleted while the first delete is written takes no other one with it", async ({ page }) => {
  test.setTimeout(240_000);
  await page.route("**/api/structure", async (route) => {
    await new Promise((done) => setTimeout(done, 2000));
    await route.continue();
  });
  await open(page);
  await pick(page, "Two");
  await expect.poll(() => ringed(page)).toBe("Two");
  const answered = page.waitForResponse(isStructure);
  await page.keyboard.press("Delete");
  await pick(page, "Three");
  await page.keyboard.press("Delete");
  await pick(page, "Four");
  expect((await answered).status()).toBe(200);
  await expect(inApp(page).getByText("Two", { exact: true })).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => ringed(page)).toBe("Four");
  // The second one named a place that is another element's by then: it is refused, and says so.
  expect(written()).toEqual(["One", "Three", "Four", "Five"]);
  await expect(inApp(page).locator("p")).toHaveText(["One", "Three", "Four", "Five"]);
});
