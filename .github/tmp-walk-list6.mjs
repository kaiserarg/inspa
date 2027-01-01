// Temporary, never for main: recent changes in the installed Inspa, with a picture of each.
//   node tmp-walk-list6.mjs <project folder> <pictures folder> <playwright-core folder>
// Drives Inspa's own window when it can be reached (WebView2 on port 9222), else Chrome on the installed app's server.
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

const till = async (what, ok, ms = 30_000) => {
  let got;
  for (const until = Date.now() + ms; Date.now() < until; await sleep(300)) {
    got = await what().catch((e) => `error: ${String(e.message).split("\n")[0]}`);
    if (ok(got)) return got;
  }
  throw new Error(`still ${JSON.stringify(got)}`);
};
const inApp = (d) => page.goto(`${url}?open=${encodeURIComponent(d)}`);

const mid = async (l) => {
  const b = await l.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, ...{ w: b.width, h: b.height } };
};
const app = () => frameAt("/").locator("iframe.ed-app").contentFrame();
const title = (t) =>
  app()
    .locator('[data-slot="card-title"]')
    .filter({ hasText: new RegExp(`^${t}`) })
    .first();
const pick = async (l) => {
  const p = await mid(l);
  await page.mouse.move(p.x + 3, p.y);
  await page.mouse.move(p.x, p.y);
  await sleep(700);
  await page.mouse.down();
  await page.mouse.up();
  await sleep(1500);
};
const tag = () => text(id("editor-selbar-tag"));
/** The dashboard's code in the project and in its designs' own copies: a hand edit makes a design first. */
const code = () => {
  const copies = join(dir, ".inspa", "worktrees", "designs");
  return [dir, ...(existsSync(copies) ? readdirSync(copies).map((d) => join(copies, d)) : [])]
    .map((d) => join(d, "src", "features", "dashboard", "index.tsx"))
    .filter((f) => existsSync(f))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
};
/** What is highlighted in the page and where the caret is. */
const caret = () =>
  title("Total").evaluate((el) => {
    const s = el.ownerDocument.getSelection();
    return { text: s.toString(), at: s.focusOffset, editing: el.isContentEditable };
  });
/** The point on screen just before letter `n` of the title. */
const letter = async (n) => {
  const l = title("Total");
  const box = await l.boundingBox();
  const { x, w } = await l.evaluate((el, at) => {
    const r = el.ownerDocument.createRange();
    const t = el.ownerDocument.createTreeWalker(el, 4).nextNode();
    r.setStart(t, at);
    r.setEnd(t, at + 1);
    const b = el.getBoundingClientRect();
    return { x: r.getBoundingClientRect().left - b.left, w: b.width };
  }, n);
  return { x: box.x + (x / w) * box.width + 1, y: box.y + box.height / 2 };
};

await step("open-project", async () => {
  await inApp(dir);
  await opened(12, 1);
  await sleep(40_000);
  return { pages: await frames.count() };
});
await step("ask-attaches-element", async () => {
  await focus("/");
  await page.keyboard.press("e");
  await sleep(1500);
  await id("composer-input").click();
  await page.keyboard.type("Make it bigger", { delay: 15 });
  await pick(title("Total Revenue"));
  const name = await tag();
  await id("composer-input").press("Home");
  await id("composer-input").press("Backspace");
  await sleep(500);
  const without = await text(id("composer-target"));
  await id("editor-selbar-ask").click();
  await sleep(800);
  const got = { name, without, chip: await text(id("composer-target")), words: await id("composer-input").evaluate((e) => e.value ?? e.textContent) };
  must(got.chip === name && without !== name && got.words === "Make it bigger", JSON.stringify(got));
  return got;
});
await step("comment-toggle", async () => {
  const b = id("editor-selbar-comment");
  const box = id("comment-inline");
  const pressed = [await b.getAttribute("aria-pressed")];
  await b.click();
  await box.waitFor();
  await box.getByRole("textbox").fill("Never mind");
  pressed.push(await b.getAttribute("aria-pressed"));
  await shot("comment-open");
  await b.click();
  await sleep(700);
  pressed.push(await b.getAttribute("aria-pressed"));
  must(!(await box.count()) && pressed.join() === "false,true,false", `${await box.count()} boxes, ${pressed}`);
  return pressed;
});
await step("lock-by-name", async () => {
  await pick(title("Total Revenue"));
  await page.keyboard.press("l");
  await id("editor-lockchip").waitFor({ timeout: 10_000 });
  await sleep(700);
  const [t, l] = [await id("editor-selbar-tag").boundingBox(), await id("editor-lockchip").boundingBox()];
  await shot("locked");
  const gap = l.x - t.x - t.width;
  const words = await text(id("editor-lockchip"));
  await page.keyboard.press("l");
  await sleep(700);
  must(Math.abs(gap - 2) < 2 && Math.abs(l.y - t.y) < 2 && words === "", JSON.stringify({ t, l, words }));
  must(!(await id("editor-lockchip").count()), "still locked");
  return { gap, name: await tag() };
});
await step("text-caret", async () => {
  await pick(title("Total Revenue"));
  const p = await letter(3);
  await page.mouse.dblclick(p.x, p.y);
  const first = await till(caret, (c) => c.editing === true && c.at === 3);
  must(first.text === "", `highlighted: ${first.text}`);
  const said = await tag();
  await shot("caret");
  await sleep(700);
  const q = await letter(8);
  await page.mouse.click(q.x, q.y);
  const second = await till(caret, (c) => c.at === 8);
  must(second.editing && second.text === "", JSON.stringify(second));
  await page.keyboard.type("X");
  const typed = await title("Total").innerText();
  await page.keyboard.press("Escape");
  await sleep(1500);
  const after = { words: await title("Total").innerText(), editing: (await caret()).editing };
  must(typed === "Total ReXvenue" && after.words === "Total Revenue" && !after.editing, JSON.stringify({ typed, after }));
  must(!code().includes("Total ReXvenue"), "Esc changed the code");
  must(said === "Enter to save · Esc to cancel", said);
  return { first, second, typed, after, said };
});
await step("text-enter-saves", async () => {
  const p = await letter(6);
  await page.mouse.dblclick(p.x, p.y);
  await till(caret, (c) => c.editing === true);
  await page.keyboard.press("End");
  await page.keyboard.type(" now", { delay: 40 });
  await page.keyboard.press("Enter");
  await till(
    async () => code().includes("Total Revenue now"),
    (ok) => ok === true,
  );
  await sleep(2500);
  const got = { words: await title("Total").innerText(), editing: (await caret()).editing };
  must(got.words === "Total Revenue now" && !got.editing, JSON.stringify(got));
  return got;
});
await step("sizes-stay", async () => {
  await focus("/");
  const f = frameAt("/");
  const size = id("open-page-size");
  const wide = () => f.evaluate((el) => Number.parseFloat(el.style.width));
  const start = await text(size);
  const e = await f.getByTestId("editor-frame-edge-right").boundingBox();
  const [x, y] = [e.x + e.width / 2, e.y + e.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y, { steps: 5 });
  await page.mouse.move(x - 90, y, { steps: 5 });
  await page.mouse.up();
  await sleep(1500);
  const dragged = await text(size);
  await size.click();
  await sleep(700);
  const menu = await text(id("open-page-size-menu"));
  await shot("size-menu");
  await id("open-page-size-menu").getByRole("menuitemradio", { name: "Desktop 1280 × 800" }).click();
  await sleep(1500);
  const got = { start, dragged, menu, back: await text(size), wide: await wide() };
  must(/^Custom/.test(dragged) && /^Desktop/.test(got.back) && got.wide === 1280, JSON.stringify(got));
  return got;
});
console.log(`${errors.size} page errors`);
for (const e of errors) console.log(`  ${e}`);
if (!own) await browser.close();
process.exit(bad ? 1 : 0);
