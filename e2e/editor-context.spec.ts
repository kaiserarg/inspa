// Context (calls, references, briefs) on a copy of examples/ledgerly with INSPA_AGENT=fake: saving it starts no design and
// changes no code, every design has the same, and a run finds what it may read in the folder it works in.
import type { ChildProcess } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { git, killTree, makeDemoCopy, removeDir, startInspa } from "./helpers";

test.setTimeout(150_000);

let app = "";
let inspa: ChildProcess | undefined;
let baseUrl = "";

test.beforeAll(async () => {
  app = makeDemoCopy(".e2e-editor-context-");
  const started = await startInspa(app);
  inspa = started.child;
  baseUrl = started.url;
});
test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  if (app) await removeDir(app);
});

const crumb = (page: Page) => page.getByTestId("editor-session");
const panel = (page: Page) => page.getByTestId("context");
const dialog = (page: Page) => page.getByTestId("context-dialog");
const item = (page: Page, title: string) => page.getByTestId("context-item").filter({ hasText: title });

test("context is saved for the whole project, and a run reads it", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("inspa.editor.welcomed", "1"));
  await page.goto(baseUrl);
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("rail-context").click();
  await expect(panel(page)).toContainText("Nothing saved yet");
  await page.getByTestId("context-files").setInputFiles({
    name: "Kickoff call.vtt",
    mimeType: "text/vtt",
    buffer: Buffer.from("WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nAna: Overdue invoices come first.\n"),
  });
  await expect(item(page, "Kickoff call")).toContainText("Call transcript");
  await item(page, "Kickoff call").getByRole("button").first().click();
  await expect(dialog(page)).toContainText("Overdue invoices come first.");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+1"); // back to Chat
  await expect(page.getByTestId("composer")).not.toContainText("Context"); // only what is attached to the message shows there
  await expect(crumb(page)).toHaveText("Original app");

  // The first change starts a design; what is added now is still the whole project's.
  await page.getByTestId("composer-input").fill("Put overdue invoices first, as in @kick");
  await page.getByRole("option", { name: /Kickoff call/ }).click();
  await expect(page.getByTestId("composer-chip-context-Kickoff call")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(crumb(page)).not.toHaveText("Original app", { timeout: 60_000 });
  const copy = () => join(app, ".inspa/worktrees/designs", readdirSync(join(app, ".inspa/worktrees/designs"))[0]!, ".inspa/context");
  await expect.poll(() => existsSync(join(copy(), "Kickoff call.vtt")), { timeout: 60_000 }).toBe(true);

  await page.getByTestId("rail-context").click();
  await panel(page).getByRole("button", { name: "Write a note" }).click();
  await panel(page).getByLabel("Name").fill("Brief");
  await panel(page).getByLabel("Text", { exact: true }).fill("Keep it calm.");
  await panel(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(item(page, "Brief")).toBeVisible();
  expect(readdirSync(join(app, ".inspa/context")).sort()).toEqual(["Brief.md", "Kickoff call.vtt"]);
  await item(page, "Kickoff call").hover();
  await item(page, "Kickoff call").getByTestId("context-more").click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(item(page, "Kickoff call")).toHaveCount(0);

  await item(page, "Brief").getByTestId("context-more").click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await dialog(page).getByLabel("Text", { exact: true }).fill("Keep it calm and short.");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await item(page, "Brief").getByRole("button").first().click();
  await expect(dialog(page)).toContainText("Keep it calm and short.");
  await dialog(page).getByRole("button", { name: "Mention in chat" }).click();
  await expect(page.getByTestId("composer-chip-context-Brief")).toBeVisible();
  expect(git(app, "status", "--short")).toBe("");
});

test("the chat saves what it is given to context when asked, and the Context tab shows it at once", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("inspa.editor.welcomed", "1"));
  await page.goto(baseUrl);
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });
  const input = page.getByTestId("composer-input");
  const before = await crumb(page).textContent();
  await input.click();
  await input.evaluate((el) => {
    const bytes = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) =>
      c.charCodeAt(0),
    );
    const data = new DataTransfer();
    data.items.add(new File([bytes], "image.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await input.fill(
    "Save this picture and the call to context:\nAna: The numbers are too small.\nBen: And the button is hard to find.\nAna: Green, then.\nBen: Fine by me.",
  );
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^Saved 2 things to context/)).toBeVisible();
  await expect(input).toHaveValue("");
  await expect(crumb(page)).toHaveText(before!);
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(item(page, "Reference picture")).toBeVisible();
  await expect(item(page, "Call transcript")).toBeVisible();

  // A file picked from the + is a chip on the message, not words in it, and is saved.
  await page.keyboard.press("ControlOrMeta+1");
  await input.click();
  await page.getByTestId("composer-plus").click();
  const picking = page.waitForEvent("filechooser");
  await page.getByTestId("composer-plus-attach").click();
  await (await picking).setFiles({ name: "Pricing brief.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n") });
  await expect(page.getByTestId("composer-chip-context-Pricing brief")).toHaveText("Pricing brief");
  await expect(input).toHaveValue("");
  await input.fill("Make the title bigger");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("chat-attached")).toHaveText("Pricing brief");
  await page.getByTestId("rail-context").click();
  await expect(item(page, "Pricing brief")).toBeVisible();

  // The AI saves with the same request, from its own process: the open tab hears of it.
  const { token } = JSON.parse(readFileSync(join(app, ".inspa/server.json"), "utf8")) as { token: string };
  const res = await page.request.post(new URL("/api/context", baseUrl).href, {
    headers: { "x-inspa-token": token },
    data: { kind: "text", name: "What we agreed", content: "Bigger numbers." },
  });
  expect(res.ok()).toBe(true);
  await expect(item(page, "What we agreed")).toBeVisible();
});
