// Playwright project `handoff-values`: Create PR says which values on the changed lines aren't from the design system,
// before they are sent. Use it writes the token as one step with its own Undo, Show on the page selects the element, and
// what is kept is said in the pull request's text. Against the GitHub of fake-github.ts.
import { execFileSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { startFakeGithub, type FakeGithub } from "./fake-github.ts";
import { killTree, makeDemoCopy, openDesign, removeDir, startInspa } from "./helpers.js";

const REPO = "ana/private-notes";
const PAGE = "src/dashboard/DashboardPage.tsx";
let scratch = "";
let app = "";
let fake: FakeGithub | undefined;
let inspa: ChildProcess | undefined;
let url = "";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** The open design's copy of the app. */
const designApp = () => {
  const design = git(app, "worktree", "list", "--porcelain")
    .split("\n")
    .flatMap((l) => (l.startsWith("worktree ") ? [l.slice("worktree ".length)] : []))
    .find((dir) => realpathSync(dir) !== realpathSync(git(app, "rev-parse", "--show-toplevel")))!;
  return join(design, git(app, "rev-parse", "--show-prefix"));
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "inspa-values-")));
  fake = await startFakeGithub(scratch);
  fake.entered = true;
  app = makeDemoCopy(".e2e-handoff-values-");
  git(app, "push", "-q", "--force", join(fake.gitRoot, `${REPO}.git`), "main");
  git(app, "remote", "add", "origin", `https://github.com/${REPO}.git`);
  const gitConfig = join(scratch, "home-gitconfig");
  writeFileSync(gitConfig, `[user]\n\tname = Ana\n\temail = ana@inspa.invalid\n[url "${fake.url}/git/"]\n\tpushInsteadOf = https://github.com/\n`);
  const started = await startInspa(app, {
    INSPA_CONFIG_DIR: join(scratch, "config"),
    INSPA_GITHUB_CLIENT_ID: "e2e-client-id",
    INSPA_GITHUB_API: `${fake.url}/api`,
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    GH_CONFIG_DIR: join(scratch, "no-gh"),
    GH_TOKEN: "",
    GITHUB_TOKEN: "",
  });
  inspa = started.child;
  url = await openDesign(started.url);
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  await fake?.close();
  if (app) await removeDir(app);
  if (scratch) await removeDir(scratch);
});

test("the values off the design system are seen, fixed or kept before the pull request is made", async ({ page, request }) => {
  test.setTimeout(180_000);
  // The design's change: a spacing with a token, and a color kept on purpose below.
  const file = join(designApp(), PAGE);
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace('<div className="dashboard__stats">', '<div className="dashboard__stats" style={{ padding: 12, color: "#2b59fe" }}>'),
  );
  // Any step first records edits made by hand.
  const marked = await request.fetch(new URL("/api/intentional", url).toString(), {
    method: "POST",
    headers: { origin: new URL(url).origin },
    data: { target: "src/layout/PageHeader.tsx:1:1", kind: "spacing" },
  });
  expect([200, 422], await marked.text()).toContain(marked.status());

  await page.goto(url);
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 30_000 });
  const openSheet = async () => {
    await page.getByTestId("editor-handoff").click();
    await page.getByTestId("export-pr").click();
    const pop = page.getByTestId("handoff");
    await expect(pop.getByTestId("handoff-send")).toBeVisible({ timeout: 30_000 });
    return pop;
  };
  let pop = await openSheet();
  const send = await pop.getByTestId("handoff-send").boundingBox();
  const asked = Date.now();
  const line = pop.getByTestId("handoff-values-line");
  await expect(line).toHaveText("2 values aren't from your design system", { timeout: 15_000 });
  test.info().annotations.push({ type: "values shown after", description: `${Date.now() - asked} ms` });
  // It came in under the button, which stayed where it was.
  expect((await pop.getByTestId("handoff-send").boundingBox())!.y).toBe(send!.y);

  await line.click();
  const rows = pop.getByTestId("handoff-value");
  await expect(rows).toHaveCount(2);
  const spacing = rows.filter({ hasText: /^12/ });
  await expect(spacing).toContainText(`${PAGE}:`);
  await expect(spacing).toContainText("--space-3");
  const axe = await new AxeBuilder({ page }).include('[data-testid="handoff"]').analyze();
  expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("values.png") });

  await spacing.getByRole("button", { name: "Use it" }).click();
  await expect(line).toHaveText("1 value isn't from your design system", { timeout: 30_000 });
  expect(readFileSync(file, "utf8")).toContain('padding: "var(--space-3)"');

  // Show on the page closes the pop-up and selects the element.
  await pop.getByTestId("handoff-value").first().getByRole("button", { name: "Show on the page" }).click();
  await expect(page.getByTestId("handoff")).toHaveCount(0);
  await expect(page.getByTestId("composer")).toContainText("DashboardPage", { timeout: 15_000 });
  await page.screenshot({ path: test.info().outputPath("shown.png") });

  // Use it was one step: one Undo takes it back, and only it.
  await page.getByTestId("editor-canvas").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => readFileSync(file, "utf8"), { timeout: 30_000 }).toContain('padding: 12, color: "#2b59fe"');

  pop = await openSheet();
  await expect(pop.getByTestId("handoff-values-line")).toHaveText("2 values aren't from your design system", { timeout: 15_000 });
  await pop.getByTestId("handoff-values-line").click();
  await pop.getByTestId("handoff-value").filter({ hasText: "#2b59fe" }).getByRole("button", { name: "Keep as it is" }).click();
  await expect(pop.getByTestId("handoff-values-line")).toHaveText("1 value isn't from your design system");
  await expect(pop.getByTestId("handoff-value").filter({ hasText: "#2b59fe" })).toContainText("Kept on purpose");

  // Sending doesn't wait for anything to be fixed.
  await pop.getByTestId("handoff-pictures").uncheck();
  await pop.getByTestId("handoff-send").click();
  await pop.getByTestId("handoff-connect").click({ timeout: 60_000 });
  await expect(pop.getByRole("heading")).toHaveText("Pull request 1 is ready", { timeout: 60_000 });
  const body = String(fake!.pulls[0]!.body);
  expect(body).toContain("1 kept as written, on purpose:");
  expect(body).toContain("color `#2b59fe`");
  expect(body).toContain("spacing `12`");
});
