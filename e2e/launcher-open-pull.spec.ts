// Opening a pull request from its address (`inspa open`, inspa:// links), against the real launcher and the GitHub of
// fake-github.ts.
//   - it says who made it, where it comes from and that its code runs here; Cancel has the focus; nothing is downloaded
//   - Edit downloads it and opens it in a tab, also in a window that has another project open already; there is no Review,
//     as no built pages are kept beside it (that one is in share-github.spec.ts)
//   - one that is private asks for the GitHub sign-in there, and then shows it; one that is gone says so
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { startFakeGithub, USER_CODE, type FakeGithub } from "./fake-github.ts";
import { removeDir } from "./helpers.js";
import { openFolder, startLauncher, tabInFront, type E2eLauncher } from "./launcher-helpers.js";

let launcher: E2eLauncher;
let fake: FakeGithub;
let scratch = "";
let projects = "";
let other = "";
let sha = "";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=e2e", "-c", "user.email=e2e@example.com", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/** An app without packages, so nothing is installed. */
function app(dir: string, says: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "vite.config.js"), "export default {};\n");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "handbook", private: true, type: "module", scripts: { dev: "node dev.mjs" } }));
  writeFileSync(
    join(dir, "dev.mjs"),
    `import { createServer } from "node:http";
createServer((_req, res) => res.setHeader("content-type", "text/html").end("<!doctype html><h1>${says}</h1>")).listen(Number(process.argv[process.argv.indexOf("--port") + 1]), "localhost");
`,
  );
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "first", "--no-gpg-sign");
}

/** The address the desktop app and `inspa open` go to. */
const address = (owner: string, repo: string, pr: number) => `${new URL("/", launcher.url)}?pull=1&owner=${owner}&repo=${repo}&pr=${pr}`;
const dialog = (page: Page) => page.getByTestId("open-pull");
const shot = async (page: Page, name: string) => {
  if (process.env.INSPA_SHOTS) await page.screenshot({ path: join(process.env.INSPA_SHOTS, `${name}.png`) });
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "inspa-open-pull-")));
  projects = join(scratch, "Inspa");
  mkdirSync(projects);
  other = join(scratch, "other");
  app(other, "Another project");
  fake = await startFakeGithub(scratch);
  const pull = join(scratch, "pull");
  app(pull, "Bolder handbook");
  sha = git(pull, "rev-parse", "HEAD");
  git(pull, "push", "-q", join(fake.gitRoot, "acme/handbook.git"), "main:refs/pull/5/head");
  const made = { state: "open", merged_at: null, maintainer_can_modify: false };
  fake.shown["/acme/handbook/pulls/5"] = {
    ...made,
    title: "Make the handbook bolder",
    user: { login: "eve" },
    head: { ref: "bolder", sha, repo: { full_name: "eve/handbook" } },
    base: { ref: "main", repo: { full_name: "acme/handbook" } },
  };
  fake.shown["/ana/private-notes/pulls/2"] = {
    ...made,
    title: "Tidy the notes",
    user: { login: "ana" },
    head: { ref: "tidy", sha, repo: { full_name: "ana/private-notes" } },
    base: { ref: "main", repo: { full_name: "ana/private-notes" } },
  };
  launcher = await startLauncher({ env: { INSPA_GITHUB_CLIENT_ID: "e2e-client-id", INSPA_GITHUB_API: `${fake.url}/api`, INSPA_PROJECTS_DIR: projects } });
  appendFileSync(launcher.gitEnv.GIT_CONFIG_GLOBAL, `[url "${fake.url}/git/"]\n\tinsteadOf = https://github.com/\n`);
});

test.afterAll(async () => {
  await launcher?.close();
  await fake?.close();
  if (scratch) await removeDir(scratch);
});

test("says what a pull request is before anything is downloaded, and opens it beside the project that is open", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(launcher.url);
  await openFolder(page, other);
  await expect(tabInFront(page)).toBeVisible({ timeout: 120_000 });

  // A link that arrives now takes the window there, as the desktop app does.
  await page.goto(address("acme", "handbook", 5));
  await expect(dialog(page)).toContainText("Make the handbook bolder");
  for (const fact of ["eve", "acme/handbook", "bolder", "Yes, the code comes from eve/handbook", "runs its code on your computer"])
    await expect(dialog(page)).toContainText(fact);
  const cancel = dialog(page).getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();
  await expect(dialog(page).getByRole("button")).toHaveText(["Cancel", "Edit"]);
  await shot(page, "open-pull-confirm");
  const axe = await new AxeBuilder({ page }).include('[data-testid="open-pull"]').analyze();
  expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);

  // Enter is Cancel: back at Home, and nothing came.
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  expect(fake.gitAsked).toEqual([]);
  expect(existsSync(join(projects, "acme"))).toBe(false);
  // The address asked once: a reload is just Home.
  await page.reload();
  await expect(page.getByTestId("home-project").first()).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);

  await page.goto(address("acme", "handbook", 5));
  await dialog(page).getByRole("button", { name: "Edit", exact: true }).click();
  const canvas = tabInFront(page);
  await expect(canvas).toBeVisible({ timeout: 120_000 });
  await expect(page.getByTestId("tab-frame")).toHaveCount(2);
  const folder = join(launcher.configDir, "pull-requests", "acme", "handbook", "pr-5");
  expect(git(folder, "rev-parse", "HEAD")).toBe(sha);
  await expect(canvas.contentFrame().getByTestId("editor-frame").first().locator("iframe").first().contentFrame().getByText("Bolder handbook")).toBeVisible({
    timeout: 60_000,
  });
  await shot(page, "open-pull-opened");
});

test("one that is gone says so, and a private one asks for the GitHub sign-in and then shows it", async ({ page }) => {
  await page.goto(address("acme", "handbook", 99));
  await expect(dialog(page).getByRole("alert")).toContainText("There is no pull request #99 in acme/handbook.");
  await expect(dialog(page).getByRole("button")).toHaveText(["Close"]);

  await page.goto(address("ana", "private-notes", 2));
  await expect(dialog(page).getByRole("alert")).toContainText("it may be private");
  await shot(page, "open-pull-private");
  await dialog(page).getByRole("button", { name: "Sign in to GitHub" }).click();
  await expect(dialog(page).getByTestId("open-repo-code")).toHaveText(USER_CODE);
  await shot(page, "open-pull-code");
  fake.entered = true;
  await expect(dialog(page)).toContainText("Tidy the notes", { timeout: 30_000 });
  await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  expect(existsSync(join(projects, "ana"))).toBe(false);
});
