// Playwright project `handoff-checks`: Create PR can run the project's checks first. Off the first time and remembered,
// Cancel sends nothing, new errors are listed with Ask to fix and Send anyway, and the pull request says how they ended.
// Against the GitHub of fake-github.ts.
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

/** Fails on the page when it says BAD; waits first, so that there is something to cancel. */
const LINT = `const { readFileSync } = require("node:fs");
setTimeout(() => {
  const bad = readFileSync("${PAGE}", "utf8").split("\\n").findIndex((l) => l.includes("BAD"));
  if (bad >= 0) console.log("${PAGE}:" + (bad + 1) + ":1: No BAD here");
  process.exit(bad >= 0 ? 1 : 0);
}, 1500);
`;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "inspa-checks-")));
  fake = await startFakeGithub(scratch);
  fake.entered = true;
  app = makeDemoCopy(".e2e-handoff-checks-");
  const pkg = JSON.parse(readFileSync(join(app, "package.json"), "utf8")) as { scripts: Record<string, string> };
  pkg.scripts.lint = "node check-page.cjs";
  delete pkg.scripts.typecheck;
  writeFileSync(join(app, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  writeFileSync(join(app, "check-page.cjs"), LINT);
  git(app, "add", "package.json", "check-page.cjs");
  git(app, "commit", "-qm", "a lint script");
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

test("the checks run first when asked, new errors hold the pull request back until it is sent anyway", async ({ page, request }) => {
  test.setTimeout(180_000);
  const file = join(designApp(), PAGE);
  writeFileSync(file, readFileSync(file, "utf8").replace('<div className="dashboard__stats">', '<div className="dashboard__stats" title="BAD">'));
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
  const box = pop.getByTestId("handoff-checks");
  await expect(box).not.toBeChecked();
  await expect(pop.getByText("node check-page.cjs")).toBeVisible();
  await box.check();
  await page.screenshot({ path: test.info().outputPath("offered.png") });

  await pop.getByTestId("handoff-pictures").uncheck();
  await pop.getByTestId("handoff-send").click();
  await pop.getByTestId("handoff-checks-cancel").click();
  await expect(pop.getByTestId("handoff-send")).toBeVisible();
  expect(fake!.pulls).toHaveLength(0);

  // Remembered for the project.
  await page.reload();
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 30_000 });
  pop = await openSheet();
  await expect(pop.getByTestId("handoff-checks")).toBeChecked();
  await pop.getByTestId("handoff-pictures").uncheck();
  await pop.getByTestId("handoff-send").click();
  const found = pop.getByTestId("handoff-checks-found");
  await expect(found).toContainText("lint: 1 new error", { timeout: 60_000 });
  await expect(found).toContainText(`${PAGE}:`);
  await expect(found).toContainText("No BAD here");
  const axe = await new AxeBuilder({ page }).include('[data-testid="handoff"]').analyze();
  expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("found.png") });

  // Ask to fix: into the chat box, nothing sent.
  await pop.getByTestId("handoff-checks-ask").click();
  await expect(page.getByTestId("handoff")).toHaveCount(0);
  await expect(page.getByTestId("composer")).toContainText("No BAD here", { timeout: 15_000 });
  expect(fake!.pulls).toHaveLength(0);

  pop = await openSheet();
  await pop.getByTestId("handoff-pictures").uncheck();
  await pop.getByTestId("handoff-send").click();
  await pop.getByTestId("handoff-checks-send").click({ timeout: 60_000 });
  await pop.getByTestId("handoff-connect").click({ timeout: 60_000 });
  await expect(pop.getByRole("heading")).toHaveText("Pull request 1 is ready", { timeout: 60_000 });
  const body = String(fake!.pulls[0]!.body);
  expect(body).toContain("## Project checks");
  expect(body).toContain("- `lint` (`node check-page.cjs`): 1 new error");
  expect(body).toContain("No BAD here");
});
