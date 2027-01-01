// Temporary, never for main: the Claude models of a Claude Code that is behind, 2026-12-31 (PR 2228), in the installed Inspa, with a picture of each.
//   node tmp-walk-models.mjs <project folder> <pictures folder> <playwright-core folder>
// Drives Inspa's own window when it can be reached (WebView2 on port 9222), else Chrome on the installed app's server.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const [dir, out, pw] = process.argv.slice(2);
const { chromium } = createRequire(join(pw, "x.js"))("playwright-core");
mkdirSync(out, { recursive: true });
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(1);
let url = process.env.WALK_URL;
if (!url) await sleep(25_000);
url ??= /url: (http:[^,]+),/.exec(readFileSync("shell-err.log", "utf8"))[1];
let browser;
for (let i = 0; !browser && !process.env.WALK_URL && i < 10; i++) {
  browser = await chromium.connectOverCDP("http://127.0.0.1:9222").catch(() => undefined);
  if (!browser) await sleep(1000);
}
let page = browser?.contexts()[0].pages()[0];
const own = !!page;
console.log(own ? "driving Inspa's own window" : "driving the installed app's server from a browser");
if (!page) {
  browser = await chromium.launch({ channel: process.env.WALK_URL ? undefined : "chrome" });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "light", acceptDownloads: true });
  await page.goto(url);
} else await page.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
page.setDefaultTimeout(30_000);
const errors = new Set();
page.on("pageerror", (e) => errors.add(String(e.message).split("\n")[0]));
page.on("response", (r) => r.status() >= 400 && errors.add(`${r.status()} ${r.url().slice(0, 180)}`));
let bad = 0;
let n = 0;
const shot = (name) =>
  page.screenshot({ path: join(out, `${String(++n).padStart(2, "0")}-${name}.png`) }).catch((e) => console.log(`no picture: ${e.message.split("\n")[0]}`));
const only = process.env.WALK_ONLY?.split(",");
const step = async (name, run) => {
  if (only && !only.some((o) => name.startsWith(o))) return;
  try {
    console.log(`${secs()}s ok   ${name} ${JSON.stringify((await run()) ?? "")}`);
  } catch (e) {
    bad++;
    console.log(
      `${secs()}s FAIL ${name}: ${String(e.message ?? e)
        .split("\n")
        .slice(0, 4)
        .join(" | ")}`,
    );
  }
  await shot(name);
};
const must = (ok, said) => {
  if (!ok) throw new Error(said);
};
const canvas = page.frameLocator('[data-testid="tab-frame"][data-active]');
const id = (t) => canvas.getByTestId(t);
const top = (t) => page.getByTestId(t);
const frames = id("editor-frame");
const text = async (l) => (await l.innerText()).replace(/\s+/g, " ").trim();
const opened = async (minutes, tabs) => {
  for (const until = Date.now() + minutes * 60_000; Date.now() < until; await sleep(1000)) {
    if (
      (await top("tab").count()) >= tabs &&
      ((await frames.count().catch(() => 0)) ||
        (await id("editor-canvas-empty")
          .count()
          .catch(() => 0)))
    )
      return;
    for (const name of ["Continue without them", "Skip", "Not now", "Continue"]) {
      const b = page.getByRole("button", { name, exact: true });
      if (await b.count().catch(() => 0))
        await b
          .first()
          .click({ timeout: 3000 })
          .catch(() => {});
    }
  }
  throw new Error(`no editor: ${(await page.locator("body").innerText()).slice(0, 600)}`);
};
const till = async (what, ok, ms = 30_000) => {
  let got;
  for (const until = Date.now() + ms; Date.now() < until; await sleep(300)) {
    got = await what().catch((e) => `error: ${String(e.message).split("\n")[0]}`);
    if (ok(got)) return got;
  }
  throw new Error(`still ${JSON.stringify(got)}`);
};
const inApp = (d) => page.goto(`${url}?open=${encodeURIComponent(d)}`);

/** Inspa's own folder for Claude Code, and the old one that was there before Inspa started (OLD_CLAUDE). */
const mine = join(process.env.INSPA_CONFIG_DIR ?? join(process.env.APPDATA, "inspa"), "agents", "claude");
const old = process.env.OLD_CLAUDE;
const version = (exe) => execFileSync(exe, ["--version"], { encoding: "utf8" }).trim();
const menu = () => text(id("composer-agent-menu"));

await step("open-project", async () => {
  console.log(`${secs()}s Claude Code at the start: ${version(old)}, Inspa's copies: ${existsSync(mine) ? readdirSync(mine) : "none"}`);
  await inApp(dir);
  await opened(12, 1);
  await sleep(3000);
  return text(id("composer"));
});
await step("models-arrive", async () => {
  await id("composer-agent").click();
  await id("composer-agent-menu").waitFor();
  let last;
  const seen = [];
  await till(
    async () => {
      const now = await menu();
      if (now !== last) {
        seen.push(`${secs()}s ${now}`);
        console.log(`${secs()}s menu: ${now}`);
        if (seen.length < 5) await shot(`menu-${seen.length}`);
      }
      last = now;
      return now;
    },
    (m) => /Opus 5\.6/.test(m) && /Sonnet 5\.6/.test(m) && !/Getting the newest/.test(m),
    8 * 60_000,
  );
  return seen.length;
});
await step("new-copy", async () => {
  const copies = readdirSync(mine).filter((v) => /^\d/.test(v));
  const newest = copies.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
  const exe = join(mine, newest, process.platform === "win32" ? "claude.exe" : "claude");
  const got = { copies, runs: version(exe), old: existsSync(old) ? version(old) : "deleted", state: readFileSync(join(mine, "update.json"), "utf8") };
  must(got.runs.startsWith(newest) && newest !== "2.1.352", JSON.stringify(got));
  return got;
});
await step("pick-opus", async () => {
  await id("composer-agent-menu")
    .getByText(/^Opus 5\.6/)
    .first()
    .click();
  await sleep(1500);
  await page.keyboard.press("Escape");
  await sleep(500);
  const words = await text(id("composer-agent"));
  must(/Opus 5\.6/.test(words), words);
  return words;
});
await step("after-reopening", async () => {
  await page.reload();
  await opened(5, 1);
  await sleep(4000);
  await id("composer-agent").click();
  await sleep(3000);
  const now = await menu();
  must(/Opus 5\.6/.test(now) && !/Getting the newest/.test(now), now);
  return now;
});
console.log(`${errors.size} page errors`);
for (const e of errors) console.log(`  ${e}`);
if (!own) await browser.close();
process.exit(bad ? 1 : 0);
