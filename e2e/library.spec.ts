// Playwright project `library` (derived from this file, see e2e/projects.mjs): the project's own design system, on a
// copy of examples/ledgerly with the fake agent: the real parts drawn live, one part with its kinds, a color changed on
// every page before it is saved and undone after, what is repeated made into one component, a component asked for, and
// what adding a well-known library would do. Nothing here installs anything.
import type { ChildProcess } from "node:child_process";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { fakeHold, type FakeHold } from "./fake-hold";
import { designDir, killTree, libraryUrl, makeDemoCopy, removeDir, seedWorkspace, startInspa } from "./helpers";

let app = "";
let registry = "";
/** What the locked library opens with: made for this run. */
const key = randomUUID();
let inspa: ChildProcess | undefined;
let baseUrl = "";
let hold: FakeHold | undefined;
const read = (file: string) => readFileSync(join(designDir(app), file), "utf8");
const diff = () => execFileSync("git", ["diff", "--", "src"], { cwd: designDir(app), encoding: "utf8" });
const changed = () =>
  diff()
    .split("\n")
    .filter((l) => /^[+-] /.test(l))
    .map((l) => l.replace(/^([+-])\s+/, "$1 ").trimEnd());

test.beforeAll(async () => {
  test.setTimeout(120_000);
  app = makeDemoCopy(".e2e-library-");
  seedWorkspace(app, {
    schemaVersion: 2,
    screens: [{ id: "s1", route: "/invoices", label: "Invoices", viewport: "desktop", x: 0, y: 0, w: 1280, h: 800 }],
    sections: [],
    flows: [],
  });
  hold = fakeHold(app);
  hold.release();
  // A registry that is a file of answers: nothing is asked over the network.
  registry = join(designDir(app), "..", `${basename(app)}.registry.json`);
  const parts = "https://parts.example";
  const shine = {
    name: "shine",
    title: "Shine",
    type: "registry:ui",
    files: [{ path: "shine.tsx", type: "registry:ui", content: "export const Shine = () => null;\n" }],
  };
  writeFileSync(
    registry,
    JSON.stringify({
      [`${parts}/r/registry.json`]: { name: "parts", homepage: parts, items: [shine, { name: "glow", type: "registry:ui" }] },
      [`${parts}/r/shine.json`]: shine,
      "https://locked.example/r/registry.json": { authorization: `Bearer ${key}`, answer: { name: "locked", items: [shine] } },
    }),
  );
  const started = await startInspa(app, { ...hold.env, INSPA_REGISTRY_STAND_IN: registry, INSPA_CONFIG_DIR: `${registry}-settings` });
  inspa = started.child;
  baseUrl = started.url;
});
test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  hold?.remove();
  if (registry) for (const at of [registry, `${registry}-settings`]) rmSync(at, { recursive: true, force: true });
  if (app) await removeDir(app);
});

const stage = (page: Page) => page.getByTestId("library-stage");
const undo = (page: Page) =>
  page.evaluate(() => fetch("/api/session/undo", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.status));

async function open(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(libraryUrl(baseUrl));
  await expect(stage(page)).toBeVisible({ timeout: 30_000 });
}

test("shows the project's real parts, and one with every kind it comes in", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && /TypeError/.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await open(page);
  const button = page.locator('[data-testid="library-part"][data-name="Button"]');
  await expect(button.locator(".ed-pv")).toHaveAttribute("data-status", "drawn", { timeout: 30_000 });

  await button.click();
  const one = page.getByTestId("library-component");
  await expect(one).toContainText("All variants and states");
  await expect(one.locator('.ed-pv[data-status="drawing"]')).toHaveCount(0, { timeout: 30_000 });
  expect(await one.locator('.ed-pv[data-status="drawn"]').count()).toBeGreaterThan(4);
  const aside = page.getByTestId("library-part-aside");
  await expect(aside).not.toContainText(".tsx");
  await aside.getByRole("tab", { name: "Code" }).click();
  await expect(aside).toContainText("src/components/Button.tsx");
  await aside.getByRole("tab", { name: "Component" }).click();

  await page.getByRole("button", { name: "Write notes" }).click();
  await page.getByRole("textbox", { name: "When to use it, one note per line" }).fill("One main button per page.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("library-notes")).toContainText("One main button per page.");
  expect(errors).toEqual([]);
});

test("the library has the chat beside it, and its own changes, apart from the designs", async ({ page }) => {
  await open(page);
  await expect(page.getByTestId("editor-library")).toHaveText("Library");
  await expect(page.getByTestId("rail-assets")).toHaveCount(0);
  await expect(page.getByTestId("editor-panel")).toHaveAttribute("data-panel", "chat");
  await page.locator('[data-testid="library-part"][data-name="Button"]').click();
  await expect(page.getByTestId("composer-chip-component-Button")).toBeVisible();
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/edit") && r.method() === "POST");
  await page.getByTestId("composer-input").fill("Make it rounder");
  await page.keyboard.press("Enter");
  const message = (await sent).postData();
  expect(message).toContain("Make it rounder");
  expect(message).toContain("component Button");
  await expect(page.getByTestId("chat-entry").last()).toHaveAttribute("data-status", /landed|done/, { timeout: 60_000 });
  await expect(page.getByTestId("library-component")).toBeVisible();
  await page.getByTestId("rail-history").click();
  await expect(page.getByTestId("editor-panel")).toHaveAttribute("data-panel", "history");
  await expect(page.getByTestId("library-component")).toBeVisible();
  expect(readdirSync(join(app, ".inspa/worktrees/designs"))).toEqual(["library"]);

  // A page it is used on opens over it, and Back comes back to the component.
  await page.getByTestId("library-component").getByTitle("Open Invoices").click();
  await expect(stage(page)).toHaveCount(0);
  await page.getByTestId("open-page-back").click();
  await expect(page.getByTestId("library-component")).toBeVisible();
  await expect.poll(() => undo(page)).toBe(200);
});

test("a color changes on the page before it is saved, saving writes one line, and undo puts it back", async ({ page }) => {
  await open(page);
  await page.locator('[data-testid="library-color"][data-name="--color-accent"]').click();
  const link = page.locator('[data-frame="s1"] iframe').first().contentFrame().locator(".sidebar__link--active").first();
  await expect(link).toHaveCSS("background-color", "rgb(43, 89, 255)", { timeout: 60_000 });

  const panel = page.getByTestId("library-style");
  const value = panel.getByTestId("library-value");
  await value.fill("nonsense");
  // One ring, around the whole field.
  await expect(page.getByTestId("editor-focus-ring")).toBeHidden();
  await expect(panel.getByRole("button", { name: "Save" })).toBeDisabled();
  await value.fill("#0f766e");
  await expect(link).toHaveCSS("background-color", "rgb(15, 118, 110)");
  expect(changed()).toEqual([]);
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("library-said")).toContainText("Saved to your code", { timeout: 30_000 });
  expect(changed()).toEqual(["- --color-accent: #2b59ff;", "+ --color-accent: #0f766e;"]);
  await expect(value).toHaveValue("#0f766e");
  await expect(link).toHaveCSS("background-color", "rgb(15, 118, 110)");
  await panel.getByRole("button", { name: "Undo" }).click();
  await expect.poll(changed).toEqual([]);
  await expect(page.getByTestId("library-said")).toContainText("Undid the change to");

  // Dark is its own line, and says it shows after it is saved.
  await panel
    .getByRole("radio", { name: "Dark" })
    .or(panel.getByRole("button", { name: "Dark" }))
    .click();
  await value.fill("#99f6e4");
  await expect(panel).toContainText("preview this one before you save");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect.poll(changed, { timeout: 30_000 }).toEqual(["- --color-accent: #5b7cff;", "+ --color-accent: #99f6e4;"]);
  await expect.poll(() => undo(page)).toBe(200);
  await expect.poll(changed).toEqual([]);
});

test("what is repeated by hand becomes one component in every place, and undo puts the page back", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await page.getByTestId("library-repeats").click();
  await expect(page.getByTestId("library-repeat")).toBeVisible();
  await page.getByTestId("library-repeat-aside").getByRole("textbox", { name: "Name" }).fill("Summary label");
  await page.getByRole("button", { name: "Make component" }).click();
  await expect(page.getByTestId("library-component")).toBeVisible({ timeout: 60_000 });
  expect(read("src/components/SummaryLabel.tsx")).toContain("export function SummaryLabel");
  expect(diff()).toContain("+            <SummaryLabel");
  await expect.poll(() => undo(page)).toBe(200);
  await expect.poll(changed).toEqual([]);
});

test("picking part of a page for a component goes on in a narrow window, where Edit folds the library away", async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.getByTestId("library-new").click();
  await page.getByRole("menuitem", { name: /Component from a page/ }).click();
  await expect(page.getByTestId("editor-inspector")).toBeVisible();
  await expect(page.getByTestId("library-making")).toContainText("Pick the part of a page");
  await page.getByTestId("library-making").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("library-making")).toHaveCount(0);
});

test("a component asked for shows beside the chat once it is written", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await page.getByTestId("library-new").click();
  // All of it can be seen and pressed.
  const whole = (el: Element) => {
    const r = el.getBoundingClientRect();
    return !!document.elementFromPoint(r.right - 12, r.top + r.height / 2)?.closest(".ed-lib-pop");
  };
  await expect.poll(() => page.getByRole("menu", { name: "Add to your library" }).evaluate(whole)).toBe(true);
  await page.getByRole("menuitem", { name: /Ask for/ }).click();
  await page.getByRole("textbox", { name: "What should it do?" }).fill("A card for a number that went up or down");
  hold!.hold();
  await page.getByRole("button", { name: "Ask Fake agent" }).click();
  await expect(page.getByTestId("library-new-screen")).toContainText("Fake agent is writing the component");
  // The fake agent makes no component, so this writes what one would while it works, in the design the message starts.
  await expect.poll(() => designDir(app), { timeout: 60_000 }).not.toBe(app);
  await expect(page.getByTestId("chat-entry").last()).toHaveAttribute("data-status", "working", { timeout: 60_000 });
  mkdirSync(join(designDir(app), "src/components"), { recursive: true });
  writeFileSync(
    join(designDir(app), "src/components/Trend.tsx"),
    'export function Trend({ kind = "up" }: { kind?: "up" | "down" }) {\n  return <strong>{kind === "up" ? "Up 12%" : "Down 8%"}</strong>;\n}\n',
  );
  hold!.release();
  const made = page.getByTestId("library-new-screen");
  await expect(made).toContainText("New, not used yet", { timeout: 60_000 });
  await expect(made.locator('.ed-pv[data-status="drawn"]')).toHaveCount(2, { timeout: 30_000 });
  await made.getByRole("button", { name: "Add to library" }).click();
  await expect(page.getByTestId("library-component")).toBeVisible();
  // The component shows before Claude is done. Until then, the next test could add nothing to the project.
  await expect(page.getByTestId("chat-entry").last()).toHaveAttribute("data-status", /landed|done/, { timeout: 60_000 });
});

test("adding a library says what it does first, and what can't be added says why", async ({ page }) => {
  await open(page);
  await page.getByTestId("library-new").click();
  await page.getByRole("menuitem", { name: /Add a library/ }).click();
  const dialog = page.getByTestId("library-add-dialog");
  await expect(dialog.locator('[data-testid^="library-add-"][aria-pressed]')).toHaveCount(8, { timeout: 30_000 });
  await dialog.getByTestId("library-add-mantine").click();
  await expect(dialog).toContainText("Installs @mantine/core");
  await expect(dialog.getByRole("button", { name: "Add Mantine" })).toBeEnabled();
  // Ledgerly has no Tailwind, which shadcn/ui is drawn with.
  await dialog.getByTestId("library-add-shadcn").click();
  await expect(dialog).toContainText("Tailwind");
  await expect(dialog.getByRole("button", { name: "Add shadcn/ui" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(read("package.json")).not.toContain("mantine");
});

test("the chat copies a component of the library that new pages use, as part of its change", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await page.getByTestId("library-new").click();
  await page.getByRole("menuitem", { name: /Add a library/ }).click();
  const dialog = page.getByTestId("library-add-dialog");
  const said = dialog.getByTestId("library-add-said");
  await dialog.getByTestId("library-add-search").fill("https://parts.example");
  await dialog.getByTestId("library-add-search").press("Enter");
  await dialog.getByRole("button", { name: "Add parts" }).click({ timeout: 30_000 });
  await expect(said).toContainText("is in your project", { timeout: 30_000 });
  await dialog.getByTestId("library-add-search").fill("");
  await dialog.getByTestId("library-linked-@parts").click();
  await dialog.getByRole("button", { name: "Use for new pages" }).click();
  await expect(said).toHaveText("New pages now use parts.", { timeout: 30_000 });
  await expect(dialog).toContainText("Fake agent builds them with parts");
  expect(JSON.parse(read("inspa/library.json"))).toMatchObject({
    newScreens: "@parts",
    registries: { "@parts": { list: [{ name: "shine" }, { name: "glow" }] } },
  });
  await page.keyboard.press("Escape");

  await page.locator('[data-testid="library-part"][data-name="Button"]').click();
  await page.getByTestId("composer-input").fill("Put a shine on it, library: shine");
  await page.keyboard.press("Enter");
  const entry = page.getByTestId("chat-entry").last();
  await expect(entry).toContainText("Put a shine on it");
  await expect(entry).toHaveAttribute("data-status", /landed|done/, { timeout: 60_000 });
  expect(read("src/components/ui/shine.tsx")).toContain("Shine");

  // One step: the component goes with the change it came with. Then the two steps of the library.
  expect(await undo(page)).toBe(200);
  expect(existsSync(join(designDir(app), "src/components/ui/shine.tsx"))).toBe(false);
  expect(read("inspa/library.json")).toContain("newScreens");
  expect(await undo(page)).toBe(200);
  expect(await undo(page)).toBe(200);
});

test("a library added by its link is kept, copies only the part a command names, and can be removed", async ({ page }) => {
  await open(page);
  await page.getByTestId("library-new").click();
  await page.getByRole("menuitem", { name: /Add a library/ }).click();
  const dialog = page.getByTestId("library-add-dialog");
  const search = dialog.getByTestId("library-add-search");
  const said = dialog.getByTestId("library-add-said");
  const find = async (text: string) => {
    await search.fill(text);
    await search.press("Enter");
  };

  await find("https://example.org");
  await expect(said).toContainText("isn't a library Inspa can read", { timeout: 30_000 });
  await expect(said).toContainText("npx shadcn add");

  await find("https://parts.example");
  await expect(dialog.getByTestId("library-add-facts")).toHaveText("2 components", { timeout: 30_000 });
  await expect(dialog).toContainText("Copies no component into your project yet");
  await expect(dialog.getByRole("link", { name: "parts.example" })).toHaveAttribute("href", "https://parts.example");
  await dialog.getByRole("button", { name: "Add parts" }).click();
  await expect(said).toContainText("is in your project", { timeout: 30_000 });
  expect(JSON.parse(read("inspa/library.json")).registries["@parts"].url).toBe("https://parts.example/r/{name}.json");
  expect(existsSync(join(designDir(app), "src/components/ui/shine.tsx"))).toBe(false);

  await find("pnpm dlx shadcn@latest add @parts/shine");
  await expect(dialog).toContainText("Copies src/components/ui/shine.tsx", { timeout: 30_000 });
  await dialog.getByRole("button", { name: "Add Shine" }).click();
  await expect(said).toContainText("Shine is in your project", { timeout: 30_000 });
  expect(read("src/components/ui/shine.tsx")).toContain("Shine");

  await search.fill("");
  await dialog.getByTestId("library-linked-@parts").click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(said).toContainText("Components you copied stay", { timeout: 30_000 });
  await expect(dialog.getByTestId("library-linked-@parts")).toHaveCount(0);
  expect(read("inspa/library.json")).not.toContain("registries");
  expect(read("src/components/ui/shine.tsx")).toContain("Shine");
});

test("a library that wants a key asks for it, and the key can be replaced and removed", async ({ page }) => {
  await open(page);
  await page.getByTestId("library-new").click();
  await page.getByRole("menuitem", { name: /Add a library/ }).click();
  const dialog = page.getByTestId("library-add-dialog");
  const said = dialog.getByTestId("library-add-said");
  const form = dialog.getByTestId("library-key-form");
  const give = async (text: string) => {
    await form.getByLabel("Key", { exact: true }).fill(text);
    await dialog.getByRole("button", { name: "Use this key" }).click();
  };
  await dialog.getByTestId("library-add-search").fill("https://locked.example");
  await dialog.getByTestId("library-add-search").press("Enter");
  await expect(form).toContainText("sends it only to locked.example/r", { timeout: 30_000 });
  await expect(form.getByLabel("Name of the header")).toHaveValue("Authorization");
  await form.getByRole("button", { name: "Part of the address" }).click();
  await expect(form.getByLabel("Name in the address")).toHaveValue("token");
  await form.getByRole("button", { name: "A header" }).click();
  await give(randomUUID());
  await expect(said).toContainText("didn't accept that key", { timeout: 30_000 });
  await give(key);
  await expect(dialog.getByTestId("library-add-facts")).toHaveText("1 component", { timeout: 30_000 });
  await expect(dialog.getByTestId("library-key")).toContainText("locked.example/r");
  await dialog.getByRole("button", { name: "Add locked" }).click();
  await expect(said).toContainText("is in your project", { timeout: 30_000 });
  expect(read("inspa/library.json")).not.toContain(key);

  await dialog.getByRole("button", { name: "Replace key" }).click();
  await give(key);
  await expect(said).toHaveText("Your new key works.", { timeout: 30_000 });
  await dialog.getByRole("button", { name: "Remove key" }).click();
  await expect(said).toContainText("removed from this computer", { timeout: 30_000 });
  await expect(dialog.getByTestId("library-key")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(said).toContainText("Components you copied stay", { timeout: 30_000 });
});
