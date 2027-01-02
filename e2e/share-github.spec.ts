// Playwright project `share-github`: Share with the design kept in the project's own GitHub, against the GitHub of
// fake-github.ts. It offers the pull request it needs, sends, updates and deletes the design there, copies the address of
// the website's page that opens it, and remembers the choice. The Inspa Cloud of fake-cloud.ts never hears of any of it.
// Then somebody else opens that link, with a fresh Inspa and nothing else on their computer: they sign in to GitHub, look
// around in reviewer mode, and get the newer version on a press.
import { execFileSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { startFakeCloud, type FakeCloud } from "./fake-cloud.ts";
import { startFakeGithub, type FakeGithub } from "./fake-github.ts";
import { killTree, makeDemoCopy, openDesign, removeDir, startInspa } from "./helpers.js";
import { startLauncher, tabInFront, type E2eLauncher } from "./launcher-helpers.js";

const REPO = "ana/private-notes";
const ADDRESS = `https://kaiserarg.github.io/inspa/open.html#${REPO}/pull/1`;
let scratch = "";
let app = "";
let fake: FakeGithub | undefined;
let cloud: FakeCloud | undefined;
let inspa: ChildProcess | undefined;
let url = "";
let reviewer: E2eLauncher | undefined;

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

test.beforeAll(async () => {
  test.setTimeout(120_000);
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "inspa-share-github-")));
  fake = await startFakeGithub(scratch);
  fake.entered = true;
  cloud = await startFakeCloud();
  app = makeDemoCopy(".e2e-share-github-");
  git(app, "push", "-q", "--force", join(fake.gitRoot, `${REPO}.git`), "main");
  // Written the ssh way, with no key on this computer: git then goes where Inspa's own sign-in sends it, the fake one.
  git(app, "remote", "add", "origin", `git@github.com:${REPO}.git`);
  const gitConfig = join(scratch, "home-gitconfig");
  writeFileSync(gitConfig, "[user]\n\tname = Ana\n\temail = ana@inspa.invalid\n");
  mkdirSync(join(scratch, "config"));
  const started = await startInspa(app, {
    INSPA_CLOUD_URL: cloud.url,
    INSPA_CONFIG_DIR: join(scratch, "config"),
    INSPA_GITHUB_CLIENT_ID: "e2e-client-id",
    INSPA_GITHUB_API: `${fake.url}/api`,
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    // None of this computer's own rules for git, and no https: whatever goes wrong, nothing reaches the real GitHub.
    GIT_CONFIG_COUNT: "0",
    GIT_ALLOW_PROTOCOL: "file:http:ssh",
    GIT_SSH_COMMAND: "sh -c 'echo Host key verification failed. >&2; exit 255'",
    GH_CONFIG_DIR: join(scratch, "no-gh"),
    GH_TOKEN: "",
    GITHUB_TOKEN: "",
  });
  inspa = started.child;
  url = await openDesign(started.url);
});

test.afterAll(async () => {
  await reviewer?.close();
  if (inspa) await killTree(inspa);
  await fake?.close();
  cloud?.close();
  if (app) await removeDir(app);
  if (scratch) await removeDir(scratch);
});

/** What GitHub has for the pull request: the package's own description and its files; null for nothing. */
function kept(): { manifest: { id: string; version: number; note?: string; head?: string; by: string; pages: unknown[] }; files: string[] } | null {
  const bare = join(fake!.gitRoot, `${REPO}.git`);
  const ref = "refs/inspa/review/1";
  if (!git(bare, "for-each-ref", ref)) return null;
  return { manifest: JSON.parse(git(bare, "show", `${ref}:review.json`)), files: git(bare, "ls-tree", "-r", "--name-only", ref).split("\n") };
}

/** The link, in an Inspa that was never used, on a computer without git. Its window, with the design in a tab. */
async function openLink(browser: Browser): Promise<Page> {
  const pull = { title: "Louder header", state: "open", merged_at: null, user: { login: "ana" }, base: { ref: "main", repo: { full_name: REPO } } };
  fake!.shown[`/${REPO}/pulls/1`] = { ...pull, head: { ref: "louder", sha: "a".repeat(40), repo: { full_name: REPO } } };
  const nothing = join(scratch, "no-programs");
  mkdirSync(nothing);
  reviewer = await startLauncher({
    env: { PATH: nothing, INSPA_GITHUB_CLIENT_ID: "e2e-client-id", INSPA_GITHUB_API: `${fake!.url}/api`, INSPA_PROJECTS_DIR: join(scratch, "projects") },
  });
  const page = await (await browser.newContext()).newPage();
  // What the link's page gives the app (site/src/open-link.js).
  const [owner, repo, , pr] = new URL(ADDRESS).hash.slice(1).split("/");
  await page.goto(`${reviewer.url}?pull=1&owner=${owner}&repo=${repo}&pr=${pr}`);
  const dialog = page.getByTestId("open-pull");
  await expect(dialog.getByRole("alert")).toContainText("it may be private");
  await dialog.getByRole("button", { name: "Sign in to GitHub" }).click();
  await expect(dialog).toContainText("Louder header", { timeout: 30_000 });
  await expect(dialog.getByRole("button")).toHaveText(["Cancel", "Review", "Edit"]);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await look(page, "open-link", "open-pull");
  const git = fake!.gitAsked.length;
  await dialog.getByRole("button", { name: "Review" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId("tab")).toContainText(REPO);
  expect(fake!.gitAsked).toHaveLength(git);
  expect(existsSync(join(scratch, "projects"))).toBe(false);
  return page;
}

async function look(page: Page, name: string, part = "editor-share-pop"): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  const axe = await new AxeBuilder({ page }).include(`[data-testid=${part}]`).analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
}

test("a design is shared through the project's GitHub and reviewed from its link, and nothing reaches Inspa Cloud", async ({
  page,
  context,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const call = async (path: string, data: unknown) => {
    const res = await request.fetch(new URL(path, url).toString(), { method: "POST", headers: { origin: new URL(url).origin }, data, timeout: 0 });
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as { variants: Array<{ id: string }> };
  };
  const target = { target: { file: "src/billing/InvoiceTable.tsx", line: 14, component: "InvoiceTable" } };
  const made = await call("/api/variants", { prompt: "Louder header", context: target, n: 2 });
  await call("/api/variants/continue", { id: made.variants[1]!.id });
  await page.goto(url);
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });

  const share = page.getByTestId("editor-share");
  const place = page.getByTestId("share-place");
  const create = page.getByTestId("share-create");
  await share.click();
  await expect(place).toBeVisible();
  await expect(place.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(create).toHaveCount(0);
  await look(page, "where");
  await place.getByRole("radio", { name: "This project's GitHub" }).click();

  // It goes with a pull request, which Share offers to make. No sign-in to Inspa Cloud on the way.
  await expect(page.getByTestId("share-needs-pr")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("share-sign-in")).toHaveCount(0);
  await expect(create).toHaveCount(0);
  await look(page, "needs-pull-request");
  await page.getByTestId("share-create-pr").click();
  const sheet = page.getByTestId("handoff");
  await sheet.getByTestId("handoff-pictures").uncheck({ timeout: 30_000 });
  await sheet.getByTestId("handoff-send").click();
  await sheet.getByTestId("handoff-connect").click({ timeout: 60_000 });
  await expect(sheet.getByRole("heading")).toHaveText("Pull request 1 is ready", { timeout: 60_000 });
  await page.keyboard.press("Escape");

  // A sign-in to Inspa Cloud from before changes nothing.
  writeFileSync(
    join(scratch, "config", "credentials.json"),
    JSON.stringify({ cloud: cloud!.url, token: cloud!.token, tokenId: "1", tokenName: "e2e", user: { id: "1", name: "Bo", email: null }, createdAt: "" }),
    { mode: 0o600 },
  );

  await share.click();
  await expect(create).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("share-github-where")).toContainText(`pull request 1 in ${REPO}`);
  await expect(page.getByText("What people see")).toBeVisible();
  expect(kept()).toBeNull();
  await look(page, "create");
  await create.click();
  await expect(page.getByTestId("share-url")).toHaveAttribute("href", ADDRESS, { timeout: 120_000 });
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(ADDRESS);
  const first = kept()!;
  expect(first.manifest).toMatchObject({ version: 1, by: "Ana" });
  expect(first.manifest.pages.length).toBeGreaterThan(1);
  expect(first.files).toContain("app/index.html");
  // Nothing was changed or pushed since the pull request was made, so a review of these pages is one of its code.
  const branch = String(fake!.pulls.at(-1)!.head);
  expect(first.manifest.head).toBe(git(join(fake!.gitRoot, `${REPO}.git`), "rev-parse", `refs/heads/${branch}`));
  await look(page, "link");

  // Somebody else opens it.
  const theirs = await openLink(browser);
  const design = tabInFront(theirs).contentFrame();
  await expect(design.getByTestId("reviewer-title")).toContainText("Version 1 by Ana");
  await expect(design.getByTestId("editor-frame")).toHaveCount(first.manifest.pages.length);
  const running = design.getByTestId("reviewer-page").first().contentFrame().locator("main").first();
  await expect(running).toBeVisible({ timeout: 30_000 });
  await expect(design.getByTestId("reviewer-newer")).toHaveCount(0);
  await theirs.screenshot({ path: test.info().outputPath("review.png") });

  // The choice and the link are there again, and an update keeps the address and the pages picked.
  await page.reload();
  await expect(page.getByTestId("editor-frame").first()).toBeVisible({ timeout: 60_000 });
  await share.click();
  await expect(place.getByRole("radio", { name: "This project's GitHub" })).toBeChecked();
  await page.getByTestId("share-update-pages").click({ timeout: 30_000 });
  await page.locator(".ds-pages input").last().uncheck();
  await page.locator("[name=note]").fill("Warmer");
  await page.getByTestId("share-update").click();
  await expect.poll(() => kept()?.manifest.version, { timeout: 120_000 }).toBe(2);
  const second = kept()!;
  expect(second.manifest).toMatchObject({ id: first.manifest.id, note: "Warmer" });
  expect(second.manifest.pages).toHaveLength(first.manifest.pages.length - 1);
  await expect(page.getByTestId("share-url")).toHaveAttribute("href", ADDRESS, { timeout: 30_000 });
  await expect(page.getByTestId("share-update-count")).toContainText(`${second.manifest.pages.length} of`);

  // They are told when they come back to it, and it opens on a press.
  const newer = design.getByTestId("reviewer-newer");
  await expect(async () => {
    await design.locator("body").evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(newer).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await expect(design.getByTestId("reviewer-title")).toContainText("Version 1 by Ana");
  await theirs.screenshot({ path: test.info().outputPath("review-newer.png") });
  await newer.getByRole("button", { name: "Open it" }).click();
  await expect(design.getByTestId("reviewer-title")).toContainText("Version 2 by Ana", { timeout: 30_000 });
  await expect(design.getByTestId("editor-frame")).toHaveCount(second.manifest.pages.length);
  await expect(running).toBeVisible({ timeout: 30_000 });
  await expect(newer).toHaveCount(0);
  // A reload of the window keeps it, and closing its tab ends it.
  await theirs.reload();
  await expect(design.getByTestId("reviewer-title")).toContainText("Version 2 by Ana", { timeout: 30_000 });
  const open = () => theirs.evaluate(() => fetch("/api/launcher/pull/review").then((r) => r.json() as Promise<{ open: string[] }>));
  expect((await open()).open).toHaveLength(1);
  await theirs.getByTestId("tab-close").click();
  await expect(theirs.getByTestId("tab-frame")).toHaveCount(0);
  await expect.poll(async () => (await open()).open).toEqual([]);
  await theirs.context().close();

  await page.getByTestId("share-delete").click();
  await page.getByTestId("share-delete-yes").click();
  await expect(create).toBeVisible({ timeout: 30_000 });
  expect(kept()).toBeNull();

  expect(cloud!.asked).toEqual([]);
});
