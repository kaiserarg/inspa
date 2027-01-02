// Playwright project `handoff-pages` (derived from this file, see e2e/projects.mjs): Create PR with only some of the
// design's pages. On Ledgerly with a local bare remote: a step on the Dashboard that also changes the card every page
// uses, one on Settings; Settings is unticked and pushed, then sent on a branch of its own. Starts `inspa` itself.
import type { ChildProcess } from "node:child_process";
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { killTree, makeDemoCopy, removeDir, openDesign, startInspa } from "./helpers";

let tmp = "";
let inspa: ChildProcess | undefined;
let inspaUrl = "";
let bare = "";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

test.beforeAll(async () => {
  test.setTimeout(120_000);
  tmp = makeDemoCopy(".e2e-handoff-pages-");
  bare = `${tmp}-remote.git`; // outside the copy: a session's steps snapshot its untracked files
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  git(tmp, "remote", "add", "origin", bare);
  git(tmp, "push", "-q", "-u", "origin", "main");
  const started = await startInspa(tmp, { GH_CONFIG_DIR: `${tmp}-remote.git/no-gh`, GH_TOKEN: "", GITHUB_TOKEN: "" });
  inspa = started.child;
  inspaUrl = await openDesign(started.url);
});

test.afterAll(async () => {
  if (inspa) await killTree(inspa);
  if (tmp) await removeDir(tmp);
  if (bare) await removeDir(bare);
});

/** The files are the design's: its own folder, not the project's. */
async function designRoot(request: APIRequestContext): Promise<string> {
  const res = await request.get(new URL("/api/designs", inspaUrl).toString());
  const { open } = (await res.json()) as { open: string | null };
  const trees = git(tmp, "worktree", "list", "--porcelain")
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice("worktree ".length));
  return trees.find((t) => open && path.basename(t) === open) ?? tmp;
}

async function step(request: APIRequestContext, root: string, route: string, summary: string, file: string, from: string, to: string): Promise<void> {
  const text = readFileSync(path.join(root, file), "utf8");
  expect(text).toContain(from);
  writeFileSync(path.join(root, file), text.replace(from, to));
  const res = await request.post(new URL("/api/session/checkpoint", inspaUrl).toString(), {
    headers: { origin: new URL(inspaUrl).origin },
    data: { summary, route },
  });
  expect(res.status(), await res.text()).toBe(200);
}

test("unticked pages stay in the design and go in a later pull request", async ({ page, request }) => {
  test.setTimeout(300_000);
  const root = await designRoot(request);
  appendFileSync(path.join(root, "src/components/Card.css"), "\n.card { outline-offset: 0; }\n");
  await step(request, root, "/dashboard", "Count the invoices", "src/dashboard/DashboardPage.tsx", '"1 invoice"', '"One invoice"');
  await step(request, root, "/settings", "Say business name", "src/settings/SettingsPage.tsx", "Company name", "Business name");

  await page.goto(inspaUrl);
  await page.getByTestId("editor-handoff").click();
  await page.getByTestId("export-pr").click();
  const pop = page.getByTestId("handoff");
  const boxes = pop.getByTestId("handoff-page");
  await expect(boxes).toHaveCount(2, { timeout: 30_000 });
  await expect(boxes.first()).toBeChecked();
  await expect(boxes.last()).toBeChecked();
  await expect(pop.getByTestId("handoff-size")).toContainText("2 pages, 3 files");
  expect((await new AxeBuilder({ page }).include('[data-testid="handoff"]').withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
  // The pop-up's heading row is no page banner: the page has one of its own.
  const landmarks = new AxeBuilder({ page }).include('[data-testid="handoff"]').withRules(["landmark-no-duplicate-banner", "landmark-banner-is-top-level"]);
  expect((await landmarks.analyze()).violations.map((v) => v.id)).toEqual([]);

  await boxes.last().uncheck();
  await expect(pop.getByTestId("handoff-size")).toContainText("1 page, 2 files");
  await expect(pop.getByTestId("handoff-change")).toHaveCount(1);
  await pop.screenshot({ path: test.info().outputPath("some-pages.png") });
  await pop.getByTestId("handoff-pictures").uncheck();
  await pop.getByTestId("handoff-send").click();

  await expect(pop.getByTestId("handoff-waiting")).toContainText("Settings", { timeout: 120_000 });
  const branches = () => git(bare, "for-each-ref", "--format=%(refname:short)", "refs/heads/inspa").split("\n").filter(Boolean).sort();
  const changed = (branch: string) => git(bare, "diff", "--name-only", "main", branch).split("\n").sort();
  const [first] = branches();
  expect(changed(first!)).toEqual(["src/components/Card.css", "src/dashboard/DashboardPage.tsx"]);
  await pop.screenshot({ path: test.info().outputPath("sent.png") });

  await pop.getByTestId("handoff-rest").click();
  await expect(pop.getByRole("heading")).toHaveText("Send the other pages");
  await expect(boxes.first()).not.toBeChecked();
  await expect(boxes.first()).toBeDisabled();
  await expect(boxes.last()).toBeChecked();
  await pop.screenshot({ path: test.info().outputPath("rest.png") });
  await pop.getByTestId("handoff-pictures").uncheck();
  await pop.getByTestId("handoff-send").click();
  await expect.poll(() => branches().length, { timeout: 120_000 }).toBe(2);
  // Settings uses the card too, so the card goes along.
  expect(changed(branches()[1]!)).toEqual(["src/components/Card.css", "src/settings/SettingsPage.tsx"]);
});
