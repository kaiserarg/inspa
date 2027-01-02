// Delete on an element of an app without the build plugin, where a place in the code (`file:line:column`) is another
// element's once the page draws the change: it takes what was picked and no more, however often it is pressed, and
// nothing is picked after it. As the first edit, when the page is swapped for the new design's, and as a later one.
import type { ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { installClock, stillAfter } from "./clock";
import { designDir, git, killTree, makeDemoCopy, product, removeDir, seedWorkspace, startInspa } from "./helpers";

const FILE = "src/screens/HomePage.tsx";
const WORDS = ["One", "Two", "Three", "Four", "Five"];
const CARDS = ["Red", "Green", "Blue", "White"];
const PAGE = `import { Card } from "./Card";

export function HomePage() {
  return (
    <section>
${WORDS.map((w) => `      <p>${w}</p>\n`).join("")}${CARDS.map((c) => `      <Card name="${c}" />\n`).join("")}    </section>
  );
}
`;
const CARD = `export function Card({ name }: { name: string }) {
  return <article style={{ padding: 8 }}>{name}</article>;
}
`;

test.describe.configure({ mode: "default" });
test.setTimeout(240_000);

let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";

test.beforeAll(async () => {
  app = makeDemoCopy(".e2e-delete-element-", join(product, "e2e", "fixtures", "react-router-app"));
  writeFileSync(join(app, FILE), PAGE);
  writeFileSync(join(app, "src/screens/Card.tsx"), CARD);
  git(app, "add", "-A");
  git(app, "commit", "-qm", "A page of rows", "--no-gpg-sign");
  seedWorkspace(app, { schemaVersion: 1, screens: [{ id: "s1", route: "/", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 }] });
  const started = await startInspa(app);
  inspa = started.child;
  baseUrl = started.url;
});
test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
});

const inPage = (page: Page) => page.frameLocator('[data-frame="s1"] iframe.ed-app');
/** What the code says is on the page, in order. */
const written = () => [...readFileSync(join(designDir(app), FILE), "utf8").matchAll(/<p>(\w+)<\/p>|name="(\w+)"/g)].map((m) => m[1] ?? m[2]);

async function open(page: Page) {
  await page.addInitScript(() => localStorage.setItem("inspa.editor.welcomed", "1"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(baseUrl);
  await expect(page.locator('[data-frame="s1"] iframe.ed-app')).toHaveAttribute("data-loaded", "", { timeout: 90_000 });
  await expect(inPage(page).getByText("One", { exact: true })).toHaveAttribute("data-inspa-src", /:\d+:\d+$/, { timeout: 60_000 });
  await page.keyboard.press("e");
}

/** Where the middle of `what`, on the page, is in the window, and how high it is there. */
async function middle(page: Page, what: Locator) {
  const f = await page.locator('[data-frame="s1"] iframe.ed-app').evaluate((i: HTMLIFrameElement) => {
    const r = i.getBoundingClientRect();
    return { x: r.left, y: r.top, k: r.width / i.offsetWidth };
  });
  const b = await what.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height };
  });
  return { x: f.x + b.x * f.k, y: f.y + b.y * f.k, h: b.h * f.k };
}

/** Ctrl-clicks the element that says `word`, and waits until it is the one picked. */
async function pick(page: Page, word: string) {
  await expect(async () => {
    const { x, y, h } = await middle(page, inPage(page).getByText(word, { exact: true }));
    await page.mouse.move(x + 2, y);
    await page.mouse.move(x, y);
    await page.keyboard.down("Control");
    await page.mouse.click(x, y);
    await page.keyboard.up("Control");
    const sel = await page.getByTestId("editor-sel").boundingBox({ timeout: 2000 });
    expect(Math.abs(sel!.y + sel!.height / 2 - y)).toBeLessThan(h * 0.5);
  }).toPass({ timeout: 30_000 });
}

/** Picks `word`, presses Delete `times` times 120 ms apart, and expects that element to go, no other, and nothing to be picked. */
async function takesOnly(page: Page, word: string, times: number) {
  const left = written().filter((w) => w !== word);
  const next = inPage(page).getByText(left[written().indexOf(word)]!, { exact: true });
  const place = await inPage(page).getByText(word, { exact: true }).getAttribute("data-inspa-src");
  await pick(page, word);
  for (let i = 0; i < times; i++) {
    if (i) await page.waitForTimeout(120);
    await page.keyboard.press("Delete");
  }
  await expect(inPage(page).getByText("One", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(inPage(page).getByText(word, { exact: true })).toHaveCount(0, { timeout: 90_000 });
  // The next element is written at its place now, and the editor knows the page as it is: it finds that one under the pointer.
  await expect(next).toHaveAttribute("data-inspa-src", place!, { timeout: 30_000 });
  await expect(async () => {
    const at = await middle(page, next);
    await page.mouse.move(at.x + 2, at.y);
    await page.mouse.move(at.x, at.y);
    const hover = await page.getByTestId("editor-hover").boundingBox({ timeout: 1000 });
    expect(at.y).toBeGreaterThan(hover!.y);
    expect(at.y).toBeLessThan(hover!.y + hover!.height);
  }).toPass({ timeout: 20_000 });
  expect(written()).toEqual(left);
  await expect(page.getByTestId("editor-sel")).toHaveCount(0);
  // Nor did a second press take the page off the canvas.
  await expect(inPage(page).getByText("One", { exact: true })).toBeVisible();
}

/** The words the selection's ring is around; null: nothing is selected. */
async function ringed(page: Page): Promise<string | null> {
  const ring = await page
    .getByTestId("editor-sel")
    .first()
    .boundingBox({ timeout: 500 })
    .catch(() => null);
  if (!ring) return null;
  for (const what of await inPage(page).locator("p, article").all()) {
    const { y, h } = await middle(page, what);
    if (Math.abs(ring.y + ring.height / 2 - y) < h * 0.5) return what.textContent();
  }
  return "";
}

/** The next edit, made at once: it takes `word`, the picked one, and no other. Undone again, for the next step. */
async function editReaches(page: Page, word: string, words: readonly string[]) {
  const at = words.indexOf(word);
  const left = words.filter((_, i) => i !== at);
  await page.keyboard.press("Delete");
  await expect(inPage(page).locator("p")).toHaveText(left, { timeout: 60_000 });
  expect(written().filter((w) => !CARDS.includes(w!))).toEqual(left);
  await expect(page.getByTestId("editor-sel")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(inPage(page).locator("p")).toHaveText([...words], { timeout: 60_000 });
}

/** Waits until the page and the editor have `words`, and expects `word` to stay picked; of two that say it, the first. */
async function staysPicked(page: Page, word: string, words: readonly string[]) {
  await expect(inPage(page).locator("p")).toHaveText([...words], { timeout: 60_000 });
  const line = 6 + words.indexOf(word);
  await expect(inPage(page).getByText(word, { exact: true }).first()).toHaveAttribute("data-inspa-src", `${FILE}:${line}:7`, { timeout: 30_000 });
  // The editor has the page's boxes as they are now: as many as there are elements.
  await expect(async () => {
    const count = await inPage(page).locator("[data-inspa-src]").count();
    await expect(page.getByTestId("editor-overlay")).toHaveAttribute("data-boxes", String(count), { timeout: 300 });
  }).toPass({ timeout: 20_000 });
  // Longer than the editor waits before it lets go of what it can't find.
  await stillAfter(page, 1500, () => expect.poll(() => ringed(page), { timeout: 3000 }).toBe(word));
}

test("an element stays picked when a delete above it is undone, and when one above it is duplicated", async ({ page }) => {
  const rest = WORDS.filter((w) => w !== "Two");
  await page.route("**/api/structure", async (route) => {
    if (route.request().postData()?.includes("duplicate")) await new Promise((done) => setTimeout(done, 2000));
    await route.continue();
  });
  await installClock(page);
  await open(page);
  await test.step("undo a delete", async () => {
    await pick(page, "Two");
    await page.keyboard.press("Delete");
    await expect(inPage(page).locator("p")).toHaveText(rest, { timeout: 90_000 });
    await pick(page, "Four");
    await page.keyboard.press("Control+z");
    await staysPicked(page, "Four", WORDS);
    await editReaches(page, "Four", WORDS);
  });
  await test.step("duplicate, and pick another while it is written", async () => {
    await pick(page, "Two");
    await page.keyboard.press("Control+d");
    await pick(page, "Four");
    const more = ["One", "Two", "Two", "Three", "Four", "Five"];
    await staysPicked(page, "Four", more);
    await editReaches(page, "Four", more);
  });
  await test.step("undo the duplicate", async () => {
    await pick(page, "Four");
    await page.keyboard.press("Control+z");
    await staysPicked(page, "Four", WORDS);
  });
  await test.step("the one that is duplicated", async () => {
    await pick(page, "Four");
    await page.keyboard.press("Control+d");
    await staysPicked(page, "Four", ["One", "Two", "Three", "Four", "Four", "Five"]);
    await page.keyboard.press("Control+z");
    await staysPicked(page, "Four", WORDS);
  });
});

/** The rows that are picked, several at once, by their place on the page. */
async function ringedRows(page: Page): Promise<number[]> {
  const rings = await page.getByTestId("editor-sel-bounds").all();
  const rows = await inPage(page).locator("p").all();
  const places = await Promise.all(rows.map((row) => middle(page, row)));
  const at = await Promise.all(rings.map((ring) => ring.boundingBox({ timeout: 500 }).catch(() => null)));
  return at.map((b) => (b ? places.findIndex(({ y, h }) => Math.abs(b.y + b.height / 2 - y) < h * 0.5) : -1)).sort((a, b) => a - b);
}

test("several duplicated at once: they stay picked, not their copies, also when that is undone", async ({ page }) => {
  await installClock(page);
  await open(page);
  await pick(page, "Two");
  // The panel that opens with the first pick moves the canvas, and its bar covers the middle of the row.
  const four = inPage(page).getByText("Four", { exact: true });
  await expect(async () => {
    const { x, y, h } = await middle(page, four);
    await page.mouse.move(x - 202, y);
    await page.mouse.move(x - 200, y);
    const hover = await page.getByTestId("editor-hover").boundingBox({ timeout: 1000 });
    expect(Math.abs(hover!.y + hover!.height / 2 - y)).toBeLessThan(h * 0.5);
  }).toPass({ timeout: 20_000 });
  await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expect.poll(() => ringedRows(page)).toEqual([1, 3]);
  await page.keyboard.press("Control+d");
  await expect(inPage(page).locator("p")).toHaveText(["One", "Two", "Two", "Three", "Four", "Four", "Five"], { timeout: 90_000 });
  await expect.poll(() => ringedRows(page), { timeout: 20_000 }).toEqual([1, 4]);
  await stillAfter(page, 1500, () => expect.poll(() => ringedRows(page), { timeout: 3000 }).toEqual([1, 4]));
  await page.keyboard.press("Control+z");
  await expect(inPage(page).locator("p")).toHaveText(WORDS, { timeout: 60_000 });
  await expect.poll(() => ringedRows(page), { timeout: 20_000 }).toEqual([1, 3]);
  await stillAfter(page, 1500, () => expect.poll(() => ringedRows(page), { timeout: 3000 }).toEqual([1, 3]));
});

test("Delete pressed twice takes only the picked element: as the first edit, as a later one, and on a component", async ({ page }) => {
  await open(page);
  for (const word of ["Two", "Three", "Green"]) await test.step(word, () => takesOnly(page, word, 2));
});

test("after one Delete nothing is picked", async ({ page }) => {
  await open(page);
  await takesOnly(page, "Four", 1);
});
