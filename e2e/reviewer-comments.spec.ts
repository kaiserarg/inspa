// Playwright project `reviewer-comments`: comments in reviewer mode, on a design that is kept beside a pull request, with
// the GitHub of fake-github.ts. Somebody opens the link, sees the pin that is there, points at a part and writes, comes
// back to it, and sends it with what they think: after signing in and seeing what goes, and only once although the
// connection breaks.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type FrameLocator, type Page, test } from "@playwright/test";
import { type FakeGithub, startFakeGithub } from "./fake-github.ts";
import { removeDir } from "./helpers.js";
import { type E2eLauncher, startLauncher, tabInFront } from "./launcher-helpers.js";

const REPO = "acme/handbook";
const HEAD = "b".repeat(40);
let scratch = "";
let fake: FakeGithub | undefined;
let launcher: E2eLauncher | undefined;

const html = (body: string) => `<!doctype html><html><head><title>Shop</title></head><body style="margin:0;font:20px sans-serif">${body}</body></html>`;
const SHOP = html('<h1>Shop</h1><a href="cart.html">Cart</a>');
const cart = (first: string) =>
  html(
    `<h1>Cart</h1>${first}<main style="padding:200px 40px 2000px"><button style="font:inherit">Pay now</button> <button style="font:inherit">Cancel</button></main>`,
  );

/** The design, where Share puts it. */
function keep(version: number, cartPage: string, head?: string): void {
  const files = {
    "review.json": JSON.stringify({
      format: 1,
      id: "abcdefghij234567abcd",
      version,
      title: "Calmer checkout",
      by: "Dana",
      at: "2026-12-01T10:00:00.000Z",
      ...(head ? { head } : {}),
      kind: "pages",
      pages: [
        { name: "Shop", src: "app/index.html", width: 800, height: 600 },
        { name: "Cart", src: "app/cart.html", width: 800, height: 600 },
      ],
    }),
    "app/index.html": SHOP,
    "app/cart.html": cartPage,
  };
  const work = mkdtempSync(join(scratch, "design-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(work, name)), { recursive: true });
    writeFileSync(join(work, name), text);
  }
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=e2e", "-c", "user.email=e2e@example.com", ...args], { cwd: work, stdio: "pipe" });
  git("init", "-q");
  git("add", ".");
  git("commit", "-q", "-m", "design", "--no-gpg-sign");
  git("push", "-q", "--force", join(fake!.gitRoot, `${REPO}.git`), "HEAD:refs/inspa/review/5");
}

/** The pull request's newest commit, as GitHub has it. */
function pushed(sha: string): void {
  fake!.shown[`/${REPO}/pulls/5`] = {
    title: "Calmer checkout",
    state: "open",
    merged_at: null,
    user: { login: "dana" },
    base: { ref: "main", repo: { full_name: REPO } },
    head: { ref: "calmer", sha, repo: { full_name: REPO } },
  };
}

test.beforeAll(async () => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), ".e2e-reviewer-comments-")));
  fake = await startFakeGithub(scratch);
  keep(1, cart(""), HEAD);
  pushed(HEAD);
  const place = { page: "Cart", src: "app/cart.html", part: { steps: "main:1/button:2", tag: "button", text: "Cancel" }, x: 0.5, y: 0.5 };
  const on = { repo: REPO, pull: 5, review: false };
  fake.written.push(
    { ...on, login: "maya", body: "When does this ship?" },
    {
      ...on,
      login: "maya",
      body: `<!-- inspa-review ${JSON.stringify({ id: "maya-0001", v: 1, place })} -->\nOn \`Cart\`, button \`Cancel\` (version 1 of the design)\n\nToo loud <img src=x onerror="document.title='Hacked'">`,
    },
  );
  launcher = await startLauncher({
    env: { INSPA_GITHUB_CLIENT_ID: "e2e-client-id", INSPA_GITHUB_API: `${fake.url}/api`, INSPA_PROJECTS_DIR: join(scratch, "projects") },
  });
});

test.afterAll(async () => {
  await launcher?.close();
  await fake?.close();
  if (scratch) await removeDir(scratch);
});

async function review(page: Page): Promise<FrameLocator> {
  await page.goto(`${launcher!.url}?pull=1&owner=acme&repo=handbook&pr=5`);
  await page.getByTestId("open-pull").getByRole("button", { name: "Review" }).click();
  const design = tabInFront(page).contentFrame();
  await expect(design.getByTestId("reviewer-title")).toContainText("Calmer checkout", { timeout: 30_000 });
  return design;
}

async function look(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  const axe = await new AxeBuilder({ page })
    .include(["[data-testid=tab-frame]", "[data-testid=reviewer]"])
    .exclude(["[data-testid=tab-frame]", "[data-testid=reviewer-page]"])
    .analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 200)).join(" | ")}`)).toEqual([]);
}

test("a comment is pinned to a part of a page, kept, and sent to the pull request once", async ({ page }) => {
  test.setTimeout(180_000);
  let design = await review(page);
  const inCart = () => design.locator('iframe[title="Cart"]').contentFrame();
  const pins = () => design.getByTestId("reviewer-pin");
  const words = () => design.getByTestId("reviewer-words");

  // The one that is there has a pin on its part, and its text is text. The one without a place is not here.
  await expect(pins()).toHaveCount(1);
  await pins().click();
  await expect(design.getByTestId("reviewer-comment")).toHaveCount(1);
  await expect(design.getByTestId("reviewer-comment")).toContainText("Cart, button “Cancel”");
  await expect(design.getByTestId("reviewer-comment")).toContainText("maya");
  await expect(design.getByTestId("reviewer-comment").locator("img")).toHaveCount(0);
  /** The middle of a button on the screen. Playwright's own box is wrong in a page that is drawn smaller. */
  const middle = async (name: string) => {
    const at = await inCart()
      .getByRole("button", { name })
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
    const box = (await design.locator('iframe[title="Cart"]').boundingBox())!;
    return { x: box.x + (at.x * box.width) / 800, y: box.y + (at.y * box.height) / 600 };
  };
  /** How far the pin's point is from there. */
  const off = async (n: number, name: string) => {
    const [pin, part] = [await pins().nth(n).boundingBox(), await middle(name)];
    return pin ? Math.hypot(pin.x - part.x, pin.y + pin.height - part.y) : Number.NaN;
  };
  await expect.poll(() => off(0, "Cancel")).toBeLessThan(4);

  // Comment, then a press on a part: the page in the frame never hears it.
  await design.getByTestId("reviewer-pick-on").click();
  const pay = await middle("Pay now");
  await expect(async () => {
    await page.mouse.move(pay.x + Math.random(), pay.y);
    await expect(design.locator(".rv-part")).toBeVisible({ timeout: 500 });
  }).toPass();
  await look(page, "pick");
  await page.mouse.click(pay.x, pay.y);
  await expect(words()).toBeFocused();
  await page.keyboard.type("Make it <b>calmer</b>");
  await expect(design.getByTestId("reviewer-comment").nth(1)).toContainText("Cart, button “Pay now”");
  await expect.poll(() => off(1, "Pay now")).toBeLessThan(4);
  await design.getByTestId("reviewer-verdict-changes").click();
  await look(page, "draft");
  await page.emulateMedia({ colorScheme: "dark" });
  await look(page, "draft-dark");
  await page.emulateMedia({ colorScheme: "light" });

  // Kept: in a tab that is closed and opened again.
  await page.getByTestId("tab-close").click();
  await expect(page.getByTestId("tab-frame")).toHaveCount(0);
  design = await review(page);
  await expect(pins()).toHaveCount(2);
  await design.getByTestId("reviewer-comments-on").click();
  await expect(words()).toHaveValue("Make it <b>calmer</b>");
  await expect(design.getByTestId("reviewer-verdict-changes")).toHaveAttribute("aria-pressed", "true");

  // In the open page the pins go with their parts, and off it with the page.
  await design.getByRole("button", { name: /^Comment 2, show/ }).click();
  await expect(design.getByTestId("open-page-bar")).toBeVisible();
  await expect.poll(() => off(1, "Pay now")).toBeLessThan(4);
  await inCart()
    .locator("body")
    .evaluate(() => scrollTo(0, 120));
  await expect.poll(() => off(1, "Pay now")).toBeLessThan(4);
  await inCart()
    .locator("body")
    .evaluate(() => scrollTo(0, 1500));
  await expect(pins()).toHaveCount(0);
  await inCart()
    .locator("body")
    .evaluate(() => void (location.href = "index.html"));
  await expect(pins()).toHaveCount(2);
  await expect(pins().first()).toHaveAttribute("data-gone", "");
  await design.getByTestId("open-page-back").click();

  // Send: they sign in, see what goes, and only then does it.
  expect(fake!.written).toHaveLength(2);
  await design.getByTestId("reviewer-send").click();
  await design.getByRole("button", { name: "Sign in to GitHub" }).click();
  await expect(design.getByTestId("open-repo-code")).toBeVisible();
  await look(page, "sign-in");
  fake!.entered = true;
  const outgoing = design.getByTestId("reviewer-outgoing");
  await expect(outgoing).toContainText("pull request 5 of acme/handbook as ana. It is public", { timeout: 30_000 });
  await expect(outgoing).toContainText("Cart, button “Pay now” (version 1 of the design)");
  await expect(outgoing).toContainText("Make it <b>calmer</b>");
  await expect(outgoing).toContainText("Needs changes: version 1 of the design");
  await expect(outgoing).toContainText("It can hold up merging this pull request.");
  await look(page, "outgoing");
  expect(fake!.written).toHaveLength(2);

  // GitHub takes the first, and the connection breaks before it says so.
  fake!.loseNext = true;
  await design.getByTestId("reviewer-send-yes").click();
  await expect(design.getByTestId("reviewer-comments").getByRole("alert")).toContainText("connection to GitHub was lost");
  // It is there already, so only the rest is left to send.
  await expect(words()).toHaveCount(0);
  await expect(pins()).toHaveCount(2);
  await look(page, "lost");
  await design.getByTestId("reviewer-send").click();
  await design.getByTestId("reviewer-send-yes").click();
  await expect(design.getByTestId("reviewer-comments")).toContainText("Sent to GitHub.", { timeout: 30_000 });
  const sent = fake!.written.slice(2);
  expect(sent.map((w) => [w.review, w.event, w.commit_id, w.body.split("\n").slice(1)])).toEqual([
    [false, undefined, undefined, ["On `Cart`, button `Pay now` (version 1 of the design)", "", "Make it &lt;b>calmer&lt;/b>"]],
    [true, "REQUEST_CHANGES", HEAD, ["Needs changes: version 1 of the design"]],
  ]);

  // Now it is one of the pull request's, with its pin.
  await expect(words()).toHaveCount(0);
  await expect(pins()).toHaveCount(2);
  await expect(design.getByTestId("reviewer-comment").nth(1)).toContainText("Make it <b>calmer</b>");
  await expect(design.getByTestId("reviewer-said")).toContainText("ana Needs changes, version 1");
  await look(page, "sent");

  // A newer version, where the part is further down: the pin is on it there.
  keep(2, cart('<p style="height:60px">Now with a note</p>'), HEAD);
  await expect(async () => {
    await design.locator("body").evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(design.getByTestId("reviewer-newer")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await design.getByTestId("reviewer-newer").getByRole("button").click();
  await expect(design.getByTestId("reviewer-title")).toContainText("Version 2", { timeout: 30_000 });
  await expect.poll(() => off(1, "Pay now")).toBeLessThan(4);
  expect(await page.title()).not.toContain("Hacked");

  // Looks good approves the code it was made from, and they are told so.
  const list = design.getByTestId("reviewer-comments");
  if (!(await list.isVisible())) await design.getByTestId("reviewer-comments-on").click();
  const before = fake!.written.length;
  await design.getByTestId("reviewer-verdict-good").click();
  await design.getByTestId("reviewer-send").click();
  await expect(outgoing).toContainText("GitHub counts it as your approval of this pull request's code.");
  await page.emulateMedia({ colorScheme: "dark" });
  await look(page, "approve-dark");
  // Somebody pushes before the press: nothing goes, and now it is no approval.
  pushed("c".repeat(40));
  await design.getByTestId("reviewer-send-yes").click();
  await expect(list.getByRole("alert")).toContainText("Something changed meanwhile, so nothing was sent.");
  await look(page, "changed-dark");
  await design.getByTestId("reviewer-send").click();
  await expect(outgoing).toContainText("as a comment and not as a review, because the pull request's code has changed since this design was sent");
  expect(fake!.written).toHaveLength(before);
  await design.getByTestId("reviewer-send-yes").click();
  await expect(list).toContainText("Sent to GitHub.");
  pushed(HEAD);
  await design.getByTestId("reviewer-verdict-good").click();
  await design.getByTestId("reviewer-send").click();
  await expect(outgoing).toContainText("your approval");
  await design.getByTestId("reviewer-send-yes").click();
  await expect(list).toContainText("Sent to GitHub.");
  expect(fake!.written.slice(before).map((w) => [w.review, w.event, w.commit_id])).toEqual([
    [false, undefined, undefined],
    [true, "APPROVE", HEAD],
  ]);
  await look(page, "list-dark");
});

test("with the keyboard, and in a small window", async ({ page }) => {
  const design = await review(page);
  const before = fake!.written.length;
  await design.getByTestId("reviewer-title").click();
  await page.keyboard.press("c");
  const sheet = design.getByRole("button", { name: "Comment on Shop" });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.keyboard.press("c");
  await sheet.focus();
  await page.keyboard.press("Enter");
  await expect(design.getByTestId("reviewer-words")).toBeFocused();
  // In a field, C is a letter.
  await page.keyboard.type("cc");
  await expect(design.getByTestId("reviewer-words")).toHaveValue("cc");
  await expect(design.getByTestId("reviewer-pick")).toHaveCount(0);
  await page.setViewportSize({ width: 480, height: 800 });
  await look(page, "small");
  await design.getByRole("button", { name: "Remove" }).click();
  await expect(design.getByTestId("reviewer-words")).toHaveCount(0);
  await expect(design.getByTestId("reviewer-send")).toBeDisabled();
  expect(fake!.written).toHaveLength(before);
});
