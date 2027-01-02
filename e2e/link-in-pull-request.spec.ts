// Playwright project `link-in-pull-request`: the open design's share link goes into its pull request, against the
// GitHub of fake-github.ts and the Inspa Cloud of fake-cloud.ts. The box is off until ticked, says when the link is
// older than the design and updates it, and the choice is there again the next time.
import { execFileSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { startFakeCloud, type FakeCloud, LINK } from "./fake-cloud.ts";
import { startFakeGithub, type FakeGithub } from "./fake-github.ts";
import { keepOnCloud, killTree, makeDemoCopy, openDesign, removeDir, startInspa } from "./helpers.js";

const REPO = "ana/private-notes";
let scratch = "";
let app = "";
let fake: FakeGithub | undefined;
let cloud: FakeCloud | undefined;
let inspa: ChildProcess | undefined;
let url = "";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

test.beforeAll(async () => {
  test.setTimeout(120_000);
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "inspa-link-pr-")));
  fake = await startFakeGithub(scratch);
  fake.entered = true;
  cloud = await startFakeCloud();
  app = makeDemoCopy(".e2e-link-pr-");
  git(app, "push", "-q", "--force", join(fake.gitRoot, `${REPO}.git`), "main");
  git(app, "remote", "add", "origin", `https://github.com/${REPO}.git`);
  const gitConfig = join(scratch, "home-gitconfig");
  writeFileSync(gitConfig, `[user]\n\tname = Ana\n\temail = ana@inspa.invalid\n[url "${fake.url}/git/"]\n\tpushInsteadOf = https://github.com/\n`);
  // Signed in to Cloud already, as `inspa login` leaves it.
  const config = join(scratch, "config");
  execFileSync("mkdir", ["-p", config]);
  writeFileSync(
    join(config, "credentials.json"),
    JSON.stringify({ cloud: cloud.url, token: cloud.token, tokenId: "1", tokenName: "e2e", user: { id: "1", name: "Bo", email: null }, createdAt: "" }),
    { mode: 0o600 },
  );
  const started = await startInspa(app, {
    INSPA_CLOUD_URL: cloud.url,
    INSPA_CONFIG_DIR: config,
    INSPA_GITHUB_CLIENT_ID: "e2e-client-id",
    INSPA_GITHUB_API: `${fake.url}/api`,
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    GH_CONFIG_DIR: join(scratch, "no-gh"),
    GH_TOKEN: "",
    GITHUB_TOKEN: "",
  });
  inspa = started.child;
  await keepOnCloud(started.url);
  url = await openDesign(started.url);
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  await fake?.close();
  cloud?.close();
  if (app) await removeDir(app);
  if (scratch) await removeDir(scratch);
});

test("the design's link goes into its pull request once ticked, updated first when it is older", async ({ page, request }) => {
  test.setTimeout(180_000);
  const call = async (path: string, data: unknown) => {
    const res = await request.fetch(new URL(path, url).toString(), { method: "POST", headers: { origin: new URL(url).origin }, data, timeout: 0 });
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as { variants: Array<{ id: string }> };
  };
  const context = { target: { file: "src/billing/InvoiceTable.tsx", line: 14, component: "InvoiceTable" } };
  const made = await call("/api/variants", { prompt: "Louder header", context, n: 2 });
  await call("/api/variants/continue", { id: made.variants[1]!.id });
  await page.goto(url);

  const openSheet = async () => {
    await page.getByTestId("editor-handoff").click();
    await page.getByTestId("export-pr").click();
    const pop = page.getByTestId("handoff");
    await expect(pop.getByTestId("handoff-send")).toBeVisible({ timeout: 30_000 });
    return pop;
  };
  // Without a link nothing shows.
  let pop = await openSheet();
  await expect(pop.getByTestId("handoff-share-link")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByTestId("editor-share").click();
  await page.getByTestId("share-create").click();
  await expect(page.getByTestId("share-url")).toBeVisible({ timeout: 90_000 });
  await page.keyboard.press("Escape");

  pop = await openSheet();
  const box = pop.getByTestId("handoff-share-link");
  await expect(box).not.toBeChecked();
  await expect(pop.getByTestId("handoff-share-stale")).toHaveCount(0);
  await box.check();
  await page.keyboard.press("Escape");

  // The design changes after the link was made.
  const design = git(app, "worktree", "list", "--porcelain")
    .split("\n")
    .flatMap((l) => (l.startsWith("worktree ") ? [l.slice("worktree ".length)] : []))
    .find((dir) => realpathSync(dir) !== realpathSync(git(app, "rev-parse", "--show-toplevel")))!;
  const inApp = join(design, git(app, "rev-parse", "--show-prefix"));
  writeFileSync(join(inApp, "public-note.txt"), "changed\n");

  pop = await openSheet();
  // The choice was kept, and the link says it is behind.
  await expect(pop.getByTestId("handoff-share-link")).toBeChecked();
  await expect(pop.getByTestId("handoff-share-stale")).toContainText("older than your changes");
  const axe = await new AxeBuilder({ page }).include('[data-testid="handoff"]').analyze();
  expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("link-in-pr.png") });
  await pop.getByTestId("handoff-share-update").click();
  await expect(pop.getByTestId("handoff-share-stale")).toHaveCount(0, { timeout: 90_000 });
  expect(cloud!.published).toHaveLength(2);

  await pop.getByTestId("handoff-pictures").uncheck();
  await pop.getByTestId("handoff-send").click();
  await pop.getByTestId("handoff-connect").click({ timeout: 60_000 });
  await expect(pop.getByRole("heading")).toHaveText("Pull request 1 is ready", { timeout: 60_000 });
  expect(String(fake!.pulls[0]!.body)).toContain(`**Try it:** <${cloud!.url}/p/${LINK}> (version 2)`);
});
