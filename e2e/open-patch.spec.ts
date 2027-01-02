// Playwright project `open-patch` (derived from this file, see e2e/projects.mjs): a patch saved by Export in one copy of a
// project opens as a design in a second copy, from the designs menu or dropped on the window. It is asked about first, and
// one that doesn't fit changes nothing. On Ledgerly with the fake agent.
import type { ChildProcess } from "node:child_process";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { git, killTree, makeDemoCopy, openDesign, removeDir, seedWorkspace, startInspa } from "./helpers";

const TABLE = "src/billing/InvoiceTable.tsx";
const ONE_PAGE = { schemaVersion: 1, screens: [{ id: "s1", route: "/", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 }] };
const copies: string[] = [];
const running: ChildProcess[] = [];

const launch = async (app: string): Promise<string> => {
  seedWorkspace(app, ONE_PAGE);
  const { child, url } = await startInspa(app);
  running.push(child);
  return url;
};

test.afterAll(async () => {
  for (const child of running) await killTree(child);
  for (const app of copies) await removeDir(app);
});

/** Drops a file on the canvas, as a drag from the desktop ends. */
async function drop(page: Page, name: string, text: string): Promise<void> {
  await page.evaluate(
    ({ name, text }) => {
      const data = new DataTransfer();
      data.items.add(new File([text], name));
      const on = document.querySelector('[data-testid="editor-canvas"]')!;
      for (const type of ["dragenter", "dragover", "drop"]) on.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
    },
    { name, text },
  );
}

test("a patch from Export opens as a design in a second copy of the project", async ({ page, request }) => {
  test.setTimeout(300_000);
  const mine = makeDemoCopy(".e2e-patch-");
  const theirs = `${mine}-2`;
  copies.push(mine, theirs);
  cpSync(mine, theirs, { recursive: true });

  const from = await openDesign(await launch(mine), "Louder header");
  const post = async (path: string, data: object) => {
    const r = await request.post(new URL(path, from).toString(), { headers: { origin: new URL(from).origin }, data, timeout: 120_000 });
    expect(r.ok(), `${path} ${await r.text()}`).toBe(true);
    return (await r.json()) as { variants: Array<{ id: string }> };
  };
  const context = { target: { file: TABLE, line: 14, component: "InvoiceTable" } };
  const { variants } = await post("/api/variants", { prompt: "Louder header", context, n: 2 });
  await post("/api/variants/continue", { id: variants[0]!.id });
  const made = readFileSync(join(mine, ".inspa", "worktrees", "designs", "louder-header", TABLE), "utf8");
  await page.goto(from);
  await expect(page.getByTestId("editor-handoff-count")).toHaveText("1", { timeout: 60_000 });
  await page.getByTestId("editor-handoff").click();
  const saved = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByTestId("export-patch").click();
  const patch = test.info().outputPath("shop-louder-header.patch");
  await (await saved).saveAs(patch);

  // The person who gets it has work of their own, not committed.
  const original = readFileSync(join(theirs, TABLE), "utf8");
  const own = `${original}// mine, not committed\n`;
  writeFileSync(join(theirs, TABLE), own);
  const head = git(theirs, "rev-parse", "HEAD");
  await page.goto(await launch(theirs));
  await expect(page.locator('[data-frame="s1"]')).toBeVisible({ timeout: 60_000 });
  const designs = join(theirs, ".inspa", "worktrees", "designs");

  // From the designs menu: it asks first, with the focus on Cancel.
  await page.getByTestId("editor-session").click();
  await page.screenshot({ path: test.info().outputPath("menu.png") });
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("designs-open-patch").click();
  await (await chooser).setFiles(patch);
  const sheet = page.getByTestId("open-patch");
  await expect(sheet.getByTestId("open-patch-file")).toHaveText(/InvoiceTable\.tsx.*Changed/);
  await expect(sheet.getByRole("heading", { level: 2 })).toContainText("Open this patch in");
  await expect(sheet.getByTestId("open-patch-runs")).toContainText("runs its code on this computer");
  await expect(sheet.getByTestId("open-patch-cancel")).toBeFocused();
  const axe = await new AxeBuilder({ page }).include('[data-testid="open-patch"]').analyze();
  expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("ask.png") });
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("editor-session")).toBeFocused();
  expect(existsSync(designs)).toBe(false);

  // One that doesn't fit says where, and can't be opened.
  const text = readFileSync(patch, "utf8");
  await drop(
    page,
    "other.patch",
    text
      .replace(/^base-commit.*\n/, "")
      .replace(/^index .*\n/gm, "")
      .replace(/^([ -])(?!-- )/gm, "$1other "),
  );
  await expect(sheet.getByTestId("open-patch-problem")).toContainText("doesn't fit this project", { timeout: 30_000 });
  await expect(sheet.getByTestId("open-patch-file")).toContainText("InvoiceTable.tsx");
  await expect(sheet.getByTestId("open-patch-go")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("no-fit.png") });
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  expect(existsSync(designs)).toBe(false);

  // Dropped on the window, and opened: a design of one change, which can be undone. Their own file is as it was.
  await drop(page, "shop-louder-header.patch", text);
  await sheet.getByTestId("open-patch-go").click();
  await expect(page.getByTestId("editor-session")).toContainText("Shop louder header", { timeout: 120_000 });
  await expect(page.getByTestId("editor-handoff-count")).toHaveText("1", { timeout: 60_000 });
  const opened = join(designs, "shop-louder-header", TABLE);
  expect(readFileSync(opened, "utf8")).toBe(made);
  expect(readFileSync(join(theirs, TABLE), "utf8")).toBe(own);
  expect(git(theirs, "rev-parse", "HEAD")).toBe(head);
  await page.screenshot({ path: test.info().outputPath("opened.png") });
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => readFileSync(opened, "utf8"), { timeout: 30_000 }).toBe(original);
});
