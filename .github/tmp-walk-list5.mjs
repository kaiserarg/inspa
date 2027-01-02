// Temporary, never for main: recent changes in the installed Inspa, with a picture of each.
//   node tmp-walk-list5.mjs <project folder> <pictures folder> <playwright-core folder>
// Drives Inspa's own window when it can be reached (WebView2 on port 9222), else Chrome on the installed app's server.
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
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
const frameAt = (route) => canvas.locator(`[data-testid="editor-frame"][aria-label$=", ${route}"]`).first();
const focus = async (route = "/") => {
  await unfocus();
  const f = frameAt(route);
  await f.hover();
  await f.getByTestId("editor-frame-expand").click();
  await id("open-page-back").waitFor({ timeout: 10_000 });
  await f.locator("iframe.ed-app").waitFor({ timeout: 60_000 });
  await sleep(4000);
  return f;
};
const unfocus = async () => {
  for (let i = 0; i < 3 && (await id("open-page-back").count()); i++) {
    await id("open-page-back").click();
    await sleep(1200);
  }
};

const theme = async (name) => {
  await top("tab-home").click();
  await page.getByRole("button", { name: "Settings" }).click();
  await sleep(700);
  await page.getByText(name, { exact: true }).first().click();
  await sleep(500);
  await page.keyboard.press("Escape");
};
const till = async (what, ok, ms = 30_000) => {
  let got;
  for (const until = Date.now() + ms; Date.now() < until; await sleep(300)) {
    got = await what().catch((e) => `error: ${String(e.message).split("\n")[0]}`);
    if (ok(got)) return got;
  }
  throw new Error(`still ${JSON.stringify(got)}`);
};
const css = (l, p) => l.first().evaluate((e, k) => getComputedStyle(e).getPropertyValue(k), p);
const say = async (words) => {
  await id("composer-input").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type(words, { delay: 15 });
  await page.keyboard.press("Enter");
};
const inApp = (d) => page.goto(`${url}?open=${encodeURIComponent(d)}`);

await step("open-project", async () => {
  await inApp(dir);
  const line = page.locator(".hm-steps .k-swirl stop");
  const colors = await line
    .first()
    .waitFor({ state: "attached", timeout: 60_000 })
    .then(() => line.evaluateAll((s) => s.map((e) => getComputedStyle(e).stopColor)))
    .catch(() => []);
  await shot("opening");
  await opened(12, 1);
  await sleep(40_000);
  must(colors.length > 1, "the swirl has no gradient");
  return { pages: await frames.count(), colors };
});
await step("home-context", async () => {
  await top("tab-home").click();
  await top("home-context").first().click();
  const d = top("project-context");
  await sleep(1500);
  await shot("context-cards");
  const words = await text(d);
  must(!/whole project|reads what it needs/i.test(words), words);
  await d.getByRole("button", { name: "Write a note" }).click();
  await d.getByLabel("Name").fill("Brand");
  await d.locator("textarea").first().fill("Our buttons are always blue.");
  await d.getByRole("button", { name: "Close" }).click();
  const ask = page.getByTestId("editor-confirm");
  const asked = await text(ask);
  await shot("context-unsaved");
  await ask.getByRole("button", { name: "Save", exact: true }).click();
  await d.waitFor({ state: "detached" });
  await top("home-context").first().click();
  await sleep(1200);
  const items = await d.getByTestId("context-item").count();
  await d.getByRole("button", { name: "Close" }).click();
  must(items === 1, `${items} items`);
  return { words, asked, items };
});
await step("composer-no-context", async () => {
  await top("tab").first().click();
  await sleep(1500);
  const words = await text(id("composer"));
  must(!/context/i.test(words), words);
  return words;
});
await step("file-as-pill", async () => {
  await id("composer-input").click();
  await id("composer-plus").click();
  const picking = page.waitForEvent("filechooser");
  await id("composer-plus-attach").click();
  await (await picking).setFiles({ name: "Pricing brief.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n") });
  const pill = id("composer-chip-context-Pricing brief");
  await pill.waitFor();
  await sleep(1500);
  const typed = await id("composer-input").evaluate((e) => e.value ?? e.textContent);
  must(typed === "", `words in the box: ${typed}`);
  must(
    readdirSync(join(dir, ".inspa", "context")).some((f) => f.startsWith("Pricing brief")),
    "not saved to context",
  );
  return text(id("composer"));
});
await step("focus-words", async () => {
  await focus("/");
  const words = await text(id("chat-about"));
  must(/is expanded, the chat only edits this page/.test(words), words);
  return { words, state: await text(id("open-page-state")) };
});
await step("default-state", async () => {
  await id("open-page-state").click();
  await sleep(800);
  const menu = await text(id("open-page-state-menu"));
  must(/Default state/.test(menu) && !/Normal/.test(menu), menu);
  await shot("state-menu");
  await page.keyboard.press("Escape");
  await unfocus();
  return menu;
});
await step("progress-history", async () => {
  await say(`Calmer cards think: The cards are in the dashboard. ${"Please keep every number where it is. ".repeat(14)}`);
  const h = id("chat-history").first();
  await h.waitFor({ timeout: 40_000 });
  await sleep(700);
  await shot("history-open");
  const seen = await text(h).catch(() => "");
  await id("chat-did").first().waitFor({ timeout: 120_000 });
  await sleep(1500);
  const did = await text(id("chat-did").first());
  await id("chat-did").first().click();
  await sleep(800);
  await shot("history-done");
  must(/The cards are in the dashboard/.test(seen + (await text(id("chat-history").first()))), seen);
  return { did, seen: seen.slice(0, 200) };
});
await step("show-all", async () => {
  const b = canvas.getByRole("button", { name: "Show all", exact: true }).first();
  const a = await b.boundingBox();
  must(a.width > 30 && a.height < 30, JSON.stringify(a));
  await b.click();
  await sleep(500);
  const l = await canvas.getByRole("button", { name: "Show less", exact: true }).first().boundingBox();
  must(l.width > 30 && l.height < 30, JSON.stringify(l));
  return { a, l };
});
const pencil = async (dy) => {
  const f = await frames.last().boundingBox();
  await page.keyboard.press("Escape");
  await id("editor-canvas")
    .click({ position: { x: 700, y: 600 }, trial: true })
    .catch(() => {});
  await page.keyboard.press("p");
  await sleep(500);
  const x = f.x + f.width + 60;
  await page.mouse.move(x, f.y + dy);
  await page.mouse.down();
  await page.mouse.move(x + 40, f.y + dy + 20, { steps: 6 });
  await page.mouse.move(x + 90, f.y + dy, { steps: 6 });
  await page.mouse.up();
  await sleep(1200);
};
const inks = () =>
  canvas
    .locator('[data-testid="editor-draw-layer"] svg')
    .evaluateAll((all) =>
      all.map((e) => ({ stroke: e.getAttribute("stroke"), around: [getComputedStyle(e).filter, getComputedStyle(e.parentElement).filter] })),
    );
await step("draw-light", async () => {
  await pencil(30);
  await id("composer-draw-colour").click();
  await sleep(500);
  const got = await inks();
  must(
    got.some((i) => i.stroke === "#1c1b18"),
    JSON.stringify(got),
  );
  return got;
});
await step("draw-dark", async () => {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await theme("Dark");
  await top("tab").first().click();
  await sleep(2500);
  await pencil(80);
  await id("composer-draw-colour").click();
  await sleep(500);
  const got = await inks();
  must(
    got.every((i) => i.stroke === "#f5f4f0" && i.around.every((a) => a === "none")),
    JSON.stringify(got),
  );
  return { got, any: await id("composer-draw-ink-any").count() };
});
await step("toasts-dark", async () => {
  for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
  for (const route of ["/apps", "/chats"]) {
    await frameAt(route).getByTestId("editor-frame-header").locator("b").click();
    await page.keyboard.press("Delete");
    await sleep(600);
  }
  const said = id("editor-toast").filter({ hasText: /^Removed .+ from canvas/ });
  // Measure once both are there and have stopped moving.
  let last = "";
  for (let i = 0; i < 40; i++) {
    const now = (await said.count()) === 2 ? JSON.stringify([await said.nth(0).boundingBox(), await said.nth(1).boundingBox()]) : "";
    if (now && now === last) break;
    last = now;
    await sleep(150);
  }
  await shot("two-toasts");
  const [a, b] = [await said.nth(0).boundingBox(), await said.nth(1).boundingBox()];
  const look = { gap: Math.round(b.y - a.y - a.height), back: await css(said, "background-color"), words: await said.allInnerTexts() };
  must(look.gap === 8, JSON.stringify(look));
  must(
    Math.max(
      ...look.back
        .match(/[\d.]+/g)
        .slice(0, 3)
        .map(Number),
    ) < 110,
    `light: ${look.back}`,
  );
  const t = Date.now();
  await till(
    () => said.count(),
    (n) => n === 0,
    15_000,
  );
  return { ...look, leftAfter: Date.now() - t };
});
const made = async (kind, name) => {
  const before = await top("tab").count();
  await top("tab-home").click();
  await page.getByRole("button", { name: "New project" }).first().click();
  const d = top("new-project");
  await d.waitFor();
  await d.getByText(kind, { exact: true }).first().click();
  await sleep(800);
  if (kind === "A library") await d.getByText("shadcn/ui", { exact: true }).first().click();
  await d.getByLabel("Name", { exact: true }).fill(name);
  await sleep(500);
  await shot(`${name}-window`);
  const at = Date.now();
  await d.getByRole("button", { name: "Create project" }).click();
  await d.waitFor({ state: "detached", timeout: 60_000 });
  const closed = Date.now() - at;
  await sleep(1500);
  await shot(`${name}-setting-up`);
  const loading = await text(page.locator("body"));
  await opened(8, before + 1);
  await sleep(6000);
  return { closed, loading: loading.slice(loading.indexOf("Setting up"), loading.indexOf("Setting up") + 260), took: Date.now() - at };
};
await step("new-without-library", async () => {
  const got = await made("No library", `Bare ${Date.now() % 10000}`);
  must(/^Setting up/.test(got.loading), got.loading);
  return got;
});
await step("first-page-card", async () => {
  await shot("first-page-empty");
  const start = await text(canvas.locator("body"));
  await say("Make a landing page for a bakery");
  const card = canvas.locator("[data-making]");
  const seen = await card
    .first()
    .waitFor({ timeout: 40_000 })
    .then(async () => ({
      making: await card.first().getAttribute("data-making"),
      swirl: await card.locator(".k-swirl").count(),
      glow: await card.locator(".k-agent").count(),
    }))
    .catch(() => "no card seen");
  await shot("first-page-making");
  must(seen.swirl && seen.glow, JSON.stringify(seen));
  return { start: start.slice(0, 300), seen };
});
await step("new-with-shadcn", async () => {
  const got = await made("A library", `Shad ${Date.now() % 10000}`);
  must(/^Setting up/.test(got.loading), got.loading);
  must(got.closed < 10_000, `the window stayed ${got.closed} ms`);
  await sleep(5000);
  return { ...got, editor: (await text(canvas.locator("body"))).slice(0, 300) };
});
await step("light-again", async () => theme("Light"));
console.log(`${errors.size} page errors`);
for (const e of errors) console.log(`  ${e}`);
if (!own) await browser.close();
process.exit(bad ? 1 : 0);
