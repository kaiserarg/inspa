// Playwright project `opened-pull-request` (derived from this file, see e2e/projects.mjs): a design made on a pull request
// that was opened in Inspa, against the GitHub of fake-github.ts.
//   - its comments are beside the design, and a fix of one stays on this computer until Send
//   - Send asks where the changes go; added, they are on the first one's branch and the next fix follows by itself
//   - someone else's newer commits are brought in under the design's changes, or the pages that clash are named
//   - a new pull request goes into the first one's branch; one that can't be added to says so
import { execFileSync, type ChildProcess } from "node:child_process";
import { appendFileSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { startFakeGithub, type FakeGithub } from "./fake-github.ts";
import { killTree, makeDemoCopy, openDesign, removeDir, startInspa } from "./helpers.js";

const REPO = "ana/private-notes";
let scratch = "";
let app = "";
let fake: FakeGithub | undefined;
let inspa: ChildProcess | undefined;
/** Inspa on the project itself, and on the first design. */
let root = "";
let url = "";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const said = (login: string, body: string, authorAssociation = "MEMBER") => ({
  id: `${login}-1`,
  url: `https://github.com/${REPO}/pull/12#${login}`,
  body,
  isMinimized: false,
  authorAssociation,
  author: { login, __typename: "User" },
  createdAt: new Date(Date.now() - 60_000).toISOString(),
});
const served = (...args: string[]) => git(join(fake!.gitRoot, `${REPO}.git`), ...args);

test.beforeAll(async () => {
  test.setTimeout(120_000);
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "inspa-opened-pull-request-")));
  fake = await startFakeGithub(scratch);
  fake.entered = true;
  app = makeDemoCopy(".e2e-opened-pull-request-");
  git(app, "push", "-q", "--force", join(fake.gitRoot, `${REPO}.git`), "main");
  // Written the ssh way, with no key on this computer: git then goes where Inspa's own sign-in sends it, the fake one.
  git(app, "remote", "add", "origin", `git@github.com:${REPO}.git`);
  // As the launcher leaves a pull request it opened (cli launcher/pull-request.ts, tried in launcher-open-pull.spec.ts).
  git(app, "checkout", "-q", "-b", "inspa/pr-12");
  appendFileSync(join(app, "src/settings/SettingsPage.tsx"), "// bolder\n");
  git(app, "-c", "user.name=Bo", "-c", "user.email=bo@inspa.invalid", "commit", "-qam", "Bolder settings");
  served("fetch", "-q", app, "HEAD:refs/heads/bolder");
  git(app, "update-ref", "refs/remotes/origin/bolder", "HEAD");
  const from = { inspaPullRequest: `https://github.com/${REPO}/pull/12`, inspaPushTo: "origin", inspaPushBranch: "bolder", inspaBaseBranch: "main" };
  for (const [key, value] of Object.entries(from)) git(app, "config", `branch.inspa/pr-12.${key}`, value);
  fake.threads = [
    {
      id: "t-bo",
      isResolved: false,
      path: "src/billing/InvoiceTable.tsx",
      line: 14,
      originalLine: 14,
      comments: { nodes: [said("bo", "This table feels cramped. Give the rows more room.")] },
    },
  ];
  const gitConfig = join(scratch, "home-gitconfig");
  writeFileSync(gitConfig, `[user]\n\tname = Ana\n\temail = ana@inspa.invalid\n[url "${fake.url}/git/"]\n\tpushInsteadOf = https://github.com/\n`);
  const started = await startInspa(app, {
    INSPA_GITHUB_CLIENT_ID: "e2e-client-id",
    INSPA_GITHUB_API: `${fake.url}/api`,
    INSPA_CONFIG_DIR: join(scratch, "config"),
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    // None of this computer's own rules for git, and no https: nothing reaches the real GitHub.
    GIT_CONFIG_COUNT: "0",
    GIT_ALLOW_PROTOCOL: "file:http:ssh",
    GIT_SSH_COMMAND: "sh -c 'echo Host key verification failed. >&2; exit 255'",
    GH_CONFIG_DIR: join(scratch, "no-gh"),
    GH_TOKEN: "",
    GITHUB_TOKEN: "",
  });
  inspa = started.child;
  root = started.url;
  url = await openDesign(root);
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  await fake?.close();
  if (app) await removeDir(app);
  if (scratch) await removeDir(scratch);
});

/** A change in a design, its page open. */
async function designWithChange(page: Page, request: APIRequestContext, at: string, option = 1): Promise<void> {
  const call = async (path: string, data: unknown) => {
    const res = await request.fetch(new URL(path, at).toString(), { method: "POST", headers: { origin: new URL(at).origin }, data, timeout: 0 });
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as { variants: Array<{ id: string }> };
  };
  const context = { target: { file: "src/billing/InvoiceTable.tsx", line: 14, component: "InvoiceTable" } };
  const made = await call("/api/variants", { prompt: "Louder header", context, n: 2 });
  await call("/api/variants/continue", { id: made.variants[option]!.id });
  await page.goto(at);
}

/** Signs in to GitHub, as Settings does. */
async function signIn(request: APIRequestContext, at: string): Promise<void> {
  const origin = new URL(at).origin;
  await request.post(`${origin}/api/session/handoff/connect`, { headers: { origin }, data: {} });
  const state = async () => ((await (await request.get(`${origin}/api/session/handoff`)).json()) as { connect: { state: string } | null }).connect?.state;
  await expect.poll(state, { timeout: 30_000 }).toBe("connected");
}

const shot = async (page: Page, name: string) => {
  if (process.env.INSPA_SHOTS) await page.screenshot({ path: join(process.env.INSPA_SHOTS, `${name}.png`) });
};

test("a fix of a comment waits for Send, which asks where it goes, and is added to the pull request", async ({ page, request }) => {
  test.setTimeout(180_000);
  await signIn(request, url);
  await designWithChange(page, request, url);
  const first = served("rev-parse", "bolder");
  await page.getByTestId("reviews-open").click({ timeout: 60_000 });
  const list = page.getByTestId("reviews");
  const bo = list.getByTestId("review").filter({ hasText: "cramped" });
  await shot(page, "opened-comments");
  await bo.getByTestId("review-fix").click();
  await expect(bo).toHaveAttribute("data-standing", "changed", { timeout: 60_000 });
  expect(served("for-each-ref", "--format=%(refname)", "refs/heads").split("\n")).toEqual(["refs/heads/bolder", "refs/heads/main"]);
  expect(served("rev-parse", "bolder")).toBe(first);

  await list.getByTestId("reviews-send").getByRole("button", { name: "Send your changes" }).click();
  const pop = page.getByTestId("handoff");
  const send = pop.getByTestId("handoff-send");
  await expect(pop.getByRole("radio")).toHaveCount(2);
  await expect(pop.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(send).toBeDisabled();
  await expect(pop).toContainText("Goes into bolder, with only your changes.");
  await shot(page, "opened-asks");
  const axe = await new AxeBuilder({ page }).include('[data-testid="handoff"]').analyze();
  expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);

  await pop.getByRole("radio", { name: "Make a new pull request" }).check();
  await expect(pop.getByTestId("handoff-title")).toBeVisible();
  await shot(page, "opened-new");
  await pop.getByRole("radio", { name: "Add to pull request 12" }).check();
  await expect(pop.getByTestId("handoff-title")).toHaveCount(0);
  await shot(page, "opened-add");
  await expect(send).toHaveText("Add to pull request 12");
  await send.click();
  await expect(pop.getByRole("heading")).toHaveText("Pull request 12 is ready", { timeout: 60_000 });
  await shot(page, "opened-added");
  const second = served("rev-parse", "bolder");
  expect(served("rev-parse", "bolder^")).toBe(first);
  expect(fake!.pulls).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(bo).toHaveAttribute("data-standing", "sent", { timeout: 60_000 });

  // It is the design's own pull request now: a reply opens the comment again, and its fix goes there by itself.
  const thread = fake!.threads[0] as { comments: { nodes: unknown[] } };
  thread.comments.nodes.push({ ...said("cleo", "A little more, please."), createdAt: new Date().toISOString() });
  await expect(bo).toContainText("A little more", { timeout: 90_000 });
  await bo.getByTestId("review-fix").click();
  await expect(bo).toHaveAttribute("data-standing", "sent", { timeout: 60_000 });
  expect(served("merge-base", second, "bolder")).toBe(second);
  expect(served("rev-parse", "bolder")).not.toBe(second);
});

test("another design makes a new pull request into the first one's branch", async ({ page, request }) => {
  test.setTimeout(180_000);
  await designWithChange(page, request, await openDesign(root, "Louder"));
  const before = served("rev-parse", "bolder");
  // Signed out, whatever ran before.
  rmSync(join(scratch, "config", "github.json"), { force: true });
  const openSheet = async () => {
    await page.getByTestId("editor-handoff").click();
    await page.getByTestId("export-pr").click();
  };
  const pop = page.getByTestId("handoff");

  // Its owner lets nobody else push to it: there is nothing to choose.
  git(app, "config", "branch.inspa/pr-12.inspaPushTo", "none");
  await openSheet();
  await expect(pop.getByTestId("handoff-cant-add")).toContainText("Inspa can't add to pull request 12");
  await expect(pop.getByRole("radio")).toHaveCount(0);
  await shot(page, "opened-cant-add");
  await page.keyboard.press("Escape");
  git(app, "config", "branch.inspa/pr-12.inspaPushTo", "origin");

  await openSheet();
  await pop.getByRole("radio", { name: "Make a new pull request" }).check();
  await pop.getByTestId("handoff-pictures").uncheck();
  await pop.getByTestId("handoff-send").click();
  // Not signed in yet: the choice is kept until it is, also when this is closed in between.
  await expect(pop.getByRole("heading")).toHaveText("GitHub isn't connected", { timeout: 60_000 });
  await page.keyboard.press("Escape");
  await openSheet();
  await pop.getByTestId("handoff-connect").click();
  await expect(pop.getByRole("heading")).toHaveText("Pull request 1 is ready", { timeout: 60_000 });
  expect(fake!.pulls).toHaveLength(1);
  expect(fake!.pulls[0]).toMatchObject({ base: "bolder" });
  expect(served("diff", "--name-only", `bolder...${String(fake!.pulls[0]!.head)}`)).toBe("src/billing/InvoiceTable.tsx");
  expect(served("rev-parse", "bolder")).toBe(before);
});

/** Someone else's commit on the pull request's branch. */
function theirs(edit: (dir: string) => void): string {
  const dir = mkdtempSync(join(scratch, "bo-"));
  git(scratch, "clone", "-q", "-b", "bolder", join(fake!.gitRoot, `${REPO}.git`), dir);
  edit(dir);
  git(dir, "-c", "user.name=Bo", "-c", "user.email=bo@inspa.invalid", "commit", "-qam", "Bo's change");
  git(dir, "push", "-q", "origin", "HEAD:bolder");
  return git(dir, "rev-parse", "HEAD");
}

test("someone else's newer changes come in first, or a new pull request is offered", async ({ page, request }) => {
  test.setTimeout(240_000);
  const at = await openDesign(root, "Together");
  await signIn(request, at);
  const bo = theirs((dir) => appendFileSync(join(dir, "src/settings/SettingsPage.tsx"), "// Bo was here\n"));
  await designWithChange(page, request, at);
  const line = page.getByTestId("pull-news");
  await expect(line).toContainText("Pull request 12 has newer changes.", { timeout: 60_000 });
  await shot(page, "moved-chat");

  const openSheet = async () => {
    await page.getByTestId("editor-handoff").click();
    await page.getByTestId("export-pr").click();
  };
  const pop = page.getByTestId("handoff");
  const send = pop.getByTestId("handoff-send");
  await openSheet();
  await pop.getByRole("radio", { name: "Add to pull request 12" }).check();
  await expect(send).toBeDisabled();
  await shot(page, "moved-sheet");
  const axe = await new AxeBuilder({ page }).include('[data-testid="handoff"]').analyze();
  expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  await pop.getByTestId("pull-get").click();
  await expect(line).toHaveCount(0, { timeout: 60_000 });
  await expect(pop.getByRole("radio", { name: "Add to pull request 12" })).toBeChecked();
  await send.click();
  await expect(pop.getByRole("heading")).toHaveText("Pull request 12 is ready", { timeout: 60_000 });
  expect(served("rev-parse", "bolder^")).toBe(bo);
  expect(served("diff", "--name-only", bo, "bolder")).toBe("src/billing/InvoiceTable.tsx");
  await page.keyboard.press("Escape");

  // Both change the same line of the table.
  const table = "src/billing/InvoiceTable.tsx";
  const was = served("show", `bolder:${table}`);
  await designWithChange(page, request, at, 0);
  await openSheet();
  await expect(send).toBeEnabled({ timeout: 60_000 });
  // While the pop-up is open, so it is the send that finds out.
  const tip = theirs((dir) => writeFileSync(join(dir, table), `${was.replace(">Customer<", ">Client<")}\n`));
  await send.click();
  await expect(pop).toContainText("theirs are safe", { timeout: 60_000 });
  await shot(page, "moved-race");
  await pop.getByTestId("pull-get").click();
  await expect(pop.getByTestId("pull-news")).toContainText("changed the same lines on InvoiceTable.tsx. Nothing was changed.", { timeout: 60_000 });
  await shot(page, "moved-clash");
  expect(served("rev-parse", "bolder")).toBe(tip);
  await page.keyboard.press("Escape");
  await line.getByTestId("pull-new").click();
  await expect(pop.getByTestId("handoff-apart")).toContainText("Pull request 12 stays as it is");
  await shot(page, "moved-apart");
  await pop.getByTestId("handoff-pictures").uncheck();
  const pulls = fake!.pulls.length;
  await send.click();
  await expect(pop.getByRole("heading")).toHaveText(`Pull request ${pulls + 1} is ready`, { timeout: 60_000 });
  expect(fake!.pulls.at(-1)).toMatchObject({ base: "bolder", head: "inspa/together" });
  expect(served("rev-parse", "bolder")).toBe(tip);

  // Merged meanwhile.
  await page.keyboard.press("Escape");
  await designWithChange(page, request, at);
  fake!.pullIs = { number: pulls + 1, state: "MERGED" };
  await page.reload();
  await expect(line).toContainText("was merged. Your changes need a new one.", { timeout: 60_000 });
  await shot(page, "moved-merged");
  fake!.pullIs = undefined;
});

test("a fork whose owner allows it gets the changes on its own branch", async ({ page, request }) => {
  test.setTimeout(180_000);
  const eve = join(fake!.gitRoot, "eve/private-notes.git");
  git(scratch, "init", "-q", "--bare", eve);
  git(eve, "fetch", "-q", app, "inspa/pr-12:refs/heads/bolder");
  git(app, "config", "branch.inspa/pr-12.inspaPushTo", "https://github.com/eve/private-notes.git");
  git(app, "update-ref", "refs/inspa/pull/12", "inspa/pr-12");
  const at = await openDesign(root, "From a fork");
  await signIn(request, at);
  await designWithChange(page, request, at);
  const pulls = fake!.pulls.length;
  const ours = served("for-each-ref", "refs/heads");
  const first = git(eve, "rev-parse", "bolder");
  await page.getByTestId("editor-handoff").click();
  await page.getByTestId("export-pr").click();
  const pop = page.getByTestId("handoff");
  await expect(pop).toContainText("Goes into main, with the changes of pull request 12 too");
  await shot(page, "opened-fork");
  await pop.getByRole("radio", { name: "Add to pull request 12" }).check();
  await pop.getByTestId("handoff-send").click();
  await expect(pop.getByRole("heading")).toHaveText("Pull request 12 is ready", { timeout: 60_000 });
  expect(git(eve, "rev-parse", "bolder^")).toBe(first);
  expect(git(eve, "diff", "--name-only", first, "bolder")).toBe("src/billing/InvoiceTable.tsx");
  expect(served("for-each-ref", "refs/heads")).toBe(ours);
  expect(fake!.pulls).toHaveLength(pulls);
  git(app, "config", "branch.inspa/pr-12.inspaPushTo", "origin");
});
