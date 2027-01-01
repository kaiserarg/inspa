// Several elements picked, on examples/ledgerly: what differs says Mixed, in grey, until something is typed or chosen
// there, and an edit lands on each of them (on the picked uses of a component, never on the component), as one change
// that one Undo takes back.
import type { ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { designDir, killTree, makeDemoCopy, removeDir, seedWorkspace, startInspa } from "./helpers";

const WORKSPACE = {
  schemaVersion: 2,
  screens: [{ id: "s1", route: "/invoices", label: "Invoices", viewport: "desktop", x: 0, y: 0, w: 1280, h: 1100 }],
  sections: [],
  flows: [],
};
const FILES = ["src/billing/InvoicesPage.tsx", "src/components/Button.css", "src/App.css"];

// Each hand edit is a git checkpoint: a loaded machine takes seconds over one.
test.setTimeout(120_000);

let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  app = makeDemoCopy(".e2e-edit-several-");
  seedWorkspace(app, WORKSPACE);
  const started = await startInspa(app);
  inspa = started.child;
  baseUrl = started.url;
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
});

const FRAME = `[data-frame="s1"] iframe.ed-app`;
const button = (page: Page, name: string) => page.frameLocator(FRAME).getByRole("button", { name });
const total = (page: Page) => page.frameLocator(FRAME).locator(".invoice-summary__value").nth(1);
const css = (at: ReturnType<typeof button>, prop: string) => at.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
// Git for Windows checks a design out with its own line endings.
const source = (file: string) => readFileSync(join(designDir(app), file), "utf8").replace(/\r\n/g, "\n");

async function open(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(new URL("/", baseUrl).toString());
  await expect(page.locator(FRAME)).toHaveAttribute("data-loaded", "", { timeout: 60_000 });
  await expect(page.getByTestId("editor-overlay")).toHaveAttribute("data-boxes", /[1-9]/, { timeout: 30_000 });
  await page.keyboard.press("e");
}

/** Clicks an element of the page once the overlay has it under the pointer; `add` picks it as well as what is picked. */
async function pick(page: Page, el: ReturnType<typeof button>, name: string, add = false) {
  if (add) await page.keyboard.down("Shift");
  await expect(async () => {
    const k = await page.locator(FRAME).evaluate((el: HTMLIFrameElement) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, k: r.width / el.offsetWidth };
    });
    const b = await el.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.move(700, 800);
    const at = [k.x + b.x * k.k, k.y + b.y * k.k] as const;
    await page.mouse.move(...at);
    // The first pick opens the panel, and the canvas moves out from under it.
    expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".ed-frame"), at)).toBe(true);
    await expect(page.getByTestId("editor-hover")).toHaveAttribute("data-name", name, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await page.mouse.down();
  await page.mouse.up();
  if (add) await page.keyboard.up("Shift");
}

test("two uses of one component change together, and the component stays as it is", async ({ page }) => {
  const before = FILES.map(source);
  await open(page);
  await pick(page, button(page, "Export"), "Button");
  await pick(page, button(page, "New invoice"), "Button", true);
  await expect(page.getByTestId("editor-inspector-name")).toHaveText("2 elements");
  await expect(page.getByTestId("editor-several-note")).toHaveText("Changes only the ones you picked, not the component.");

  // What differs is Mixed; what they share isn't.
  const fill = page.getByTestId("editor-field-fill");
  await expect(fill).toHaveAttribute("data-state", "mixed", { timeout: 15_000 });
  await expect(page.getByTestId("editor-field-size").locator("input")).not.toHaveValue("");
  await expect(page.getByTestId("editor-design-selection-colors")).toBeVisible();

  const size = page.getByTestId("editor-field-size").locator("input");
  await size.click();
  await size.fill("");
  await size.pressSequentially("19");
  await size.press("Enter");
  await expect(page.getByTestId("editor-your-edits-count")).toHaveText("1 change", { timeout: 30_000 });
  for (const name of ["Export", "New invoice"]) await expect.poll(() => css(button(page, name), "font-size"), { timeout: 15_000 }).toBe("19px");
  expect(source(FILES[1]!).startsWith(before[1]!.trimEnd())).toBe(true);
  expect(source(FILES[1]!)).toContain(".btn.button-export {\n  font-size: 19px;\n}");
  expect(source(FILES[1]!)).toContain(".btn.button-new-invoice {\n  font-size: 19px;\n}");

  await page.getByTestId("editor-your-edits-count").click();
  await page.getByTestId("editor-your-edits-undo-all").click();
  await expect(page.getByTestId("editor-your-edits")).toHaveCount(0, { timeout: 30_000 });
  expect(FILES.map(source)).toEqual(before);
});

test("something else picked right after an edit: the page follows the code again, also after Undo all", async ({ page }) => {
  await open(page);
  const names = ["Export", "New invoice"];
  await pick(page, button(page, names[0]!), "Button");
  await pick(page, button(page, names[1]!), "Button", true);
  const was = await css(button(page, names[0]!), "font-size");
  const input = page.getByTestId("editor-field-size").locator("input");
  await expect(input).not.toHaveValue("", { timeout: 15_000 });
  // The first change swaps the page for the design's own.
  for (const size of ["21", "23"]) {
    await input.click();
    await input.fill(size);
    await input.press("Enter");
    await expect.poll(() => source(FILES[1]!), { timeout: 30_000 }).toContain(`font-size: ${size}px;`);
    if (size === "21") {
      await expect(page.getByTestId("editor-your-edits-status")).toHaveText("Saved", { timeout: 30_000 });
      for (const name of names) await expect.poll(() => css(button(page, name), "font-size"), { timeout: 15_000 }).toBe("21px");
    }
  }
  // Another change, while the page can still be waiting for that one's code.
  const totalWas = await css(total(page), "font-size");
  await pick(page, total(page), "strong");
  await expect(page.getByTestId("editor-inspector-name")).toHaveText("Bold text");
  await expect(input).toHaveValue(/./);
  await input.focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("editor-your-edits-count")).toHaveText("2 changes", { timeout: 30_000 });
  await page.getByTestId("editor-your-edits-count").click({ timeout: 30_000 });
  await page.getByTestId("editor-your-edits-undo-all").click();
  await expect(page.getByTestId("editor-your-edits")).toHaveCount(0, { timeout: 30_000 });
  for (const name of names) await expect.poll(() => css(button(page, name), "font-size"), { timeout: 15_000 }).toBe(was);
  await expect.poll(() => css(total(page), "font-size"), { timeout: 15_000 }).toBe(totalWas);
});

test("their variants show Mixed, and a pick writes both", async ({ page }) => {
  const before = source(FILES[0]!);
  await open(page);
  await pick(page, button(page, "Export"), "Button");
  await pick(page, button(page, "New invoice"), "Button", true);
  const variant = page.getByTestId("editor-variant-variant");
  await expect(variant.locator("option:checked")).toHaveText("Mixed", { timeout: 15_000 });
  await variant.selectOption("secondary");
  await expect.poll(() => source(FILES[0]!), { timeout: 30_000 }).toContain('<Button variant="secondary">New invoice</Button>\n          </>');
  await expect(variant).toHaveValue("secondary");
  await variant.selectOption("primary");
  await expect.poll(() => source(FILES[0]!), { timeout: 30_000 }).toContain("<Button>Export</Button>");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(FILES[0]!), { timeout: 30_000 }).toBe(before);
});

test("two different things: each steps from its own size, and one color of the selection changes alone", async ({ page }) => {
  const before = FILES.map(source);
  await open(page);
  await pick(page, button(page, "New invoice"), "Button");
  await pick(page, total(page), "strong", true);
  await expect(page.getByTestId("editor-inspector-src")).toContainText("Button");
  const size = page.getByTestId("editor-field-size");
  await expect(size).toHaveAttribute("data-state", "mixed", { timeout: 15_000 });
  const was = [await css(button(page, "New invoice"), "font-size"), await css(total(page), "font-size")].map(parseFloat);
  expect(was[0]).not.toBe(was[1]);
  await size.locator("input").focus();
  await page.keyboard.press("Shift+ArrowUp");
  await expect.poll(() => css(button(page, "New invoice"), "font-size")).toBe(`${was[0]! + 10}px`);
  await expect.poll(() => css(total(page), "font-size")).toBe(`${was[1]! + 10}px`);
  await page.keyboard.press("Enter");
  await expect.poll(() => source(FILES[1]!), { timeout: 30_000 }).toContain(`.btn.button-new-invoice {\n  font-size: ${was[0]! + 10}px;\n}`);

  // The words of the total and nothing else.
  const colors = page.getByTestId("editor-design-selection-colors");
  const ink = await css(total(page), "color");
  let at = -1;
  // The page is just being swapped for the design's own.
  await expect
    .poll(
      async () => (at = await colors.locator(".ed-design-sw").evaluateAll((els, c) => els.findIndex((e) => getComputedStyle(e).backgroundColor === c), ink)),
      {
        timeout: 15_000,
      },
    )
    .toBeGreaterThanOrEqual(0);
  const field = page.getByTestId(`editor-field-sc-${at}`).locator("input");
  const label = await css(button(page, "New invoice"), "color");
  await field.focus();
  await field.fill("#b42318");
  await field.press("Enter");
  await expect.poll(() => css(total(page), "color"), { timeout: 15_000 }).toBe("rgb(180, 35, 24)");
  expect(await css(button(page, "New invoice"), "color")).toBe(label);
  await expect.poll(() => source(FILES[2]!) + source(FILES[1]!), { timeout: 30_000 }).toMatch(/color: #b42318/);

  // In the page, after the field: Undo is the editor's.
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => FILES.map(source), { timeout: 30_000 }).toEqual(before);
});
