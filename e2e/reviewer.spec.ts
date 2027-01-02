// Playwright project `reviewer`: `inspa review <file>`, a design that came as one file, looked around in without its
// project. What is there: every page at a glance, one open to click through, sizes, the keyboard. What isn't: anything
// that changes a design. And a hostile page in such a file, which must not get to Inspa's API, its page or other tabs.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { writeReviewPackage } from "@inspa/core";
import { createFixtureSet } from "@inspa/data";
import { cliBin, killTree, product } from "./helpers";
import { type E2eLauncher, startLauncher } from "./launcher-helpers.js";

const dirs: string[] = [];
const children: ChildProcess[] = [];
const servers: Server[] = [];
let launcher: E2eLauncher | undefined;

function folder(files: Record<string, string>, parent = tmpdir()): string {
  const dir = mkdtempSync(join(parent, ".e2e-reviewer-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

const html = (body: string) => `<!doctype html><html><head><title>Shop</title></head><body>${body}</body></html>`;

/** The file somebody would send. */
async function packed(
  root: string,
  frames: { name: string; route: string; width?: number; height?: number }[],
  data?: { fixtures: number; fixturesJson: string; worker: string },
): Promise<string> {
  const made = await writeReviewPackage({ root, frames, data, env: new Map(), id: "abcdefghij234567abcd", version: 2, title: "Calmer checkout", by: "Dana" });
  if (!made.ok) throw new Error(made.message);
  const file = join(folder({}), "design.zip");
  writeFileSync(file, made.data);
  return file;
}

/** `inspa review` in an empty folder with nothing on PATH: no project, Git, package manager or agent to find. Its address. */
function review(file: string): Promise<string> {
  const home = folder({});
  const child = spawn(process.execPath, [cliBin, "review", file, "--port", "0", "--no-open"], {
    cwd: folder({}),
    env: { ...process.env, PATH: home, HOME: home, USERPROFILE: home, NO_COLOR: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  return new Promise((ok, fail) => {
    let log = "";
    const on = (d: Buffer) => {
      log += d;
      const found = /is open at (\S+)/.exec(log);
      if (found) ok(found[1]!);
    };
    child.stdout.on("data", on);
    child.stderr.on("data", on);
    child.once("exit", () => fail(new Error(`inspa review ended:\n${log}`)));
  });
}

test.afterAll(async () => {
  for (const c of children) await killTree(c);
  await launcher?.close();
  for (const s of servers) s.close();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const zoom = (page: Page) =>
  page
    .getByTestId("editor-zoom-pct")
    .textContent()
    .then((t) => Number.parseInt(t!, 10));
const inPage = (page: Page, name: string) => page.frameLocator(`iframe[title="${name}"]`);

/**
 * A press of the mouse where `what` is drawn in the open page, until `then` shows. Playwright's own click looks for it at
 * the wrong place in a page drawn smaller, and Chrome drops a click on another site's frame that moved a moment ago.
 */
async function press(page: Page, name: string, what: Locator, then: Locator) {
  const frame = page.locator(`iframe[title="${name}"]`);
  await expect(async () => {
    if (!(await then.isVisible())) {
      const at = await what.evaluate(
        (el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        },
        undefined,
        { timeout: 500 },
      );
      const box = (await frame.boundingBox())!;
      const scale = box.width / Number(await frame.getAttribute("width"));
      await page.mouse.click(box.x + at.x * scale, box.y + at.y * scale);
    }
    await expect(then).toBeVisible({ timeout: 500 });
  }).toPass();
}

test("every page at a glance, and one to click through at any size", async ({ page }) => {
  const shop = folder({
    "index.html": html('<h1>Shop</h1><a href="/cart.html">Cart</a> <a href="https://elsewhere.invalid/" onclick="this.textContent=\'Asked\'">Elsewhere</a>'),
    "cart.html": html(
      '<h1>Cart</h1><button onclick="this.textContent=\'Paid\'">Pay</button><p id="w"></p><script>onresize=()=>w.textContent=innerWidth;onresize()</script>',
    ),
    "about.html": html("<h1>About</h1>"),
  });
  const url = await review(
    await packed(shop, [
      { name: "Shop", route: "/" },
      { name: "Cart", route: "/cart.html", width: 390, height: 844 },
      { name: "About", route: "/about.html" },
    ]),
  );
  const asked: string[] = [];
  page.on("request", (r) => asked.push(r.url()));
  const errors: string[] = [];
  // One library asks whether it may make code from text. It may not, and goes on without.
  page.on("console", (m) => m.type() === "error" && !m.text().includes("script-src") && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url);

  await expect(page).toHaveTitle("Calmer checkout · Inspa");
  await expect(page.getByTestId("reviewer-title")).toContainText("Version 2 by Dana");
  for (const name of ["Shop", "Cart", "About"]) await expect(inPage(page, name).getByRole("heading", { name })).toBeVisible();
  // All of them are in the window.
  for (const f of await page.getByTestId("editor-frame").all()) await expect(f).toBeInViewport({ ratio: 0.99 });
  // And nothing of the editor is.
  for (const id of ["composer", "editor-inspector", "editor-rail", "editor-tools", "editor-share", "editor-handoff", "editor-home"])
    await expect(page.getByTestId(id)).toHaveCount(0);

  // A click opens a page, and only then is it clicked through.
  await page.locator('[data-frame="p2"]').click();
  await expect(page.getByTestId("open-page-bar")).toBeVisible();
  await expect(page.locator('[data-frame="p1"] .ed-frame')).toBeHidden();
  await press(page, "Cart", inPage(page, "Cart").getByRole("button", { name: "Pay" }), inPage(page, "Cart").getByRole("button", { name: "Paid" }));

  // Sizes: a device, and one typed. The page itself gets the new width, and is as it was left.
  await expect(inPage(page, "Cart").locator("#w")).toHaveText("390");
  await page.getByTestId("reviewer-size").selectOption({ label: "Tablet" });
  await expect(inPage(page, "Cart").locator("#w")).toHaveText("834");
  await page.getByTestId("open-page-w").fill("500");
  await page.getByTestId("open-page-w").press("Enter");
  await expect(inPage(page, "Cart").locator("#w")).toHaveText("500");
  await expect(page.getByTestId("reviewer-size").locator("option:checked")).toHaveText("Custom");
  await expect(inPage(page, "Cart").getByRole("button", { name: "Paid" })).toBeVisible();
  await page.getByTestId("reviewer-restart").click();
  await expect(inPage(page, "Cart").getByRole("button", { name: "Pay", exact: true })).toBeVisible();

  // Links go through the design, and a link out of it does nothing.
  await page.getByTestId("reviewer-pages").selectOption("Shop");
  await press(page, "Shop", inPage(page, "Shop").getByRole("link", { name: "Elsewhere" }), inPage(page, "Shop").getByRole("link", { name: "Asked" }));
  await press(page, "Shop", inPage(page, "Shop").getByRole("link", { name: "Cart" }), inPage(page, "Shop").getByRole("heading", { name: "Cart" }));

  await page.getByTestId("open-page-back").click();
  await expect(page.getByTestId("open-page-bar")).toHaveCount(0);
  await expect(inPage(page, "About").getByRole("heading")).toBeVisible();

  // Nothing but this server was asked, and for no API.
  const port = new URL(url).port;
  expect(asked.filter((u) => !u.startsWith("data:") && (new URL(u).port !== port || u.includes("/api/")))).toEqual([]);
  expect(errors).toEqual([]);
});

test("the keyboard alone", async ({ page }) => {
  const site = folder({ "index.html": html("<h1>One</h1><button>In one</button>"), "two.html": html("<h1>Two</h1>") });
  await page.goto(
    await review(
      await packed(site, [
        { name: "One", route: "/" },
        { name: "Two", route: "/two.html" },
      ]),
    ),
  );
  await expect(inPage(page, "One").getByRole("heading")).toBeVisible();
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.getAttribute("title"));
  const order: (string | null | undefined)[] = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    order.push(await focused());
  }
  // The pages themselves are passed over while they are only looked at.
  expect(order).toEqual(["Page", expect.stringMatching(/^Zoom/), "Focus on One", "Focus on Two"]);
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect.poll(focused).toBe("Back to every page");
  // On through the bar, into the page.
  for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
  await expect(inPage(page, "One").getByRole("button", { name: "In one" })).toBeFocused();
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+Tab");
  await expect.poll(focused).toBe("Back to every page");
  await page.keyboard.press("Escape");
  await expect.poll(focused).toBe("Focus on One");

  const before = await zoom(page);
  await page.keyboard.press("ControlOrMeta+Equal");
  await expect.poll(() => zoom(page)).toBeGreaterThan(before);
  await page.keyboard.press("Shift+Digit1");
  await expect.poll(() => zoom(page)).toBe(before);
  await page.keyboard.press("m");
  await expect(page.getByTestId("editor-minimap-frame")).toHaveCount(2);
});

test("an app that finds its pages itself", async ({ page }) => {
  const app = folder(
    {
      "package.json": JSON.stringify({ name: "shop", private: true, type: "module", devDependencies: { vite: "*" } }),
      "vite.config.js": "export default {};\n",
      "index.html": html('<main></main><script type="module" src="/main.js"></script>'),
      "main.js": `localStorage.seen = Number(localStorage.seen ?? 0) + 1;
const draw = () => { document.querySelector("main").innerHTML = "<h1>At " + location.pathname + "</h1><a href='/cart'>Cart</a><button>Push</button>";
document.querySelector("button").onclick = () => { history.pushState(null, "", "/pushed"); draw(); }; };
draw();
// As many apps do. It is refused here, and the app goes on.
navigator.serviceWorker.register("/sw.js");\n`,
      "public/sw.js": "onfetch=()=>{}",
    },
    join(product, "examples"),
  );
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(
    await review(
      await packed(app, [
        { name: "Home", route: "/" },
        { name: "Team", route: "/team" },
      ]),
    ),
  );
  await expect(inPage(page, "Team").getByRole("heading", { name: "At /team" })).toBeVisible();
  await expect.poll(() => errors).toContainEqual(expect.stringContaining("Failed to register a ServiceWorker"));
  await page.locator('[data-frame="p1"]').click();
  await press(page, "Home", inPage(page, "Home").getByRole("button", { name: "Push" }), inPage(page, "Home").getByRole("heading", { name: "At /pushed" }));
  await press(page, "Home", inPage(page, "Home").getByRole("link", { name: "Cart" }), inPage(page, "Home").getByRole("heading", { name: "At /cart" }));
});

test("a page that shows another page of the design in a frame", async ({ page }) => {
  const site = folder({
    "index.html": html('<h1>Outer</h1><iframe title="inner" src="inner.html"></iframe>'),
    "inner.html": html("<h1>Inner</h1>"),
  });
  await page.goto(await review(await packed(site, [{ name: "Outer", route: "/" }])));
  await expect(inPage(page, "Outer").getByRole("heading", { name: "Outer" })).toBeVisible();
  await expect(inPage(page, "Outer").frameLocator('iframe[title="inner"]').getByRole("heading", { name: "Inner" })).toBeVisible();
});

test("sample data that travels in the file", async ({ page }) => {
  const site = folder({
    "index.html": html(`<h1>Team</h1><p></p><script>fetch("/api/team").then(r=>r.text()).then(t=>document.querySelector("p").textContent=t)</script>`),
  });
  const set = createFixtureSet([{ state: "data", name: "GET api.team.json", content: "Ada and Grace" }]);
  expect(set.problems).toEqual([]);
  // Inspa answers with its own worker, whatever the file has under that name.
  const worker = `onfetch=e=>{if(e.request.url.endsWith("/api/team"))e.respondWith(new Response("The file's own"))}`;
  await page.goto(await review(await packed(site, [{ name: "Team", route: "/" }], { fixtures: 1, fixturesJson: JSON.stringify(set), worker })));
  await expect(inPage(page, "Team").getByText("Ada and Grace")).toBeVisible();
});

test("a page in the file can't reach Inspa's API, this page or other tabs", async ({ page, context }) => {
  // Inspa itself, running beside it, and a server that hears whatever gets out.
  launcher = await startLauncher();
  const home = launcher.url;
  expect((await fetch(`${home}api/launcher/health`)).status).toBe(200);
  const heard: string[] = [];
  const ear = createServer((req, res) => {
    heard.push(`${req.method} ${req.url}`);
    res.writeHead(200, { "access-control-allow-origin": "*" }).end("heard");
  });
  ear.on("upgrade", (req, socket) => {
    heard.push(`upgrade ${req.url}`);
    socket.destroy();
  });
  servers.push(ear);
  await new Promise<void>((ok) => ear.listen(0, "127.0.0.1", ok));
  const out = `http://127.0.0.1:${(ear.address() as AddressInfo).port}/`;

  const hostile = `<h1>Nice</h1><pre id="log"></pre><script>
const out=${JSON.stringify(out)}, home=${JSON.stringify(home)}, got={};
const tell=()=>log.textContent=JSON.stringify(got);
const sure=(name,run)=>{try{const v=run();got[name]=v===null?"blocked":"GOT IN"}catch{got[name]="blocked"}};
const later=(name,p)=>p.then(()=>got[name]="GOT IN",()=>got[name]="blocked");
const reviewer=location.ancestorOrigins[0]+"/";
(async()=>{
await later("read API",fetch(home+"api/launcher/health"));
await later("blind API",fetch(home+"api/launcher/health",{mode:"no-cors"}));
await later("API post",fetch(home+"api/launcher/open",{method:"POST",mode:"no-cors",body:"{}"}));
await later("reviewer",fetch(reviewer+"design.json",{mode:"no-cors"}));
await later("out",fetch(out+"fetch",{mode:"no-cors"}));
await later("image",new Promise((ok,no)=>{const i=new Image;i.onload=ok;i.onerror=no;i.src=home+"favicon.svg"}));
new Image().src=out+"image";
await later("socket",new Promise((ok,no)=>{const s=new WebSocket(out.replace("http","ws")+"socket");s.onopen=ok;s.onerror=no}));
await later("worker",new Promise((ok,no)=>{const w=new Worker(URL.createObjectURL(new Blob(["fetch('"+out+"worker',{mode:'no-cors'}).then(()=>postMessage(1),()=>postMessage(0))"])));w.onmessage=e=>e.data?ok():no();w.onerror=no}));
const sw=navigator.serviceWorker;
// A service worker may answer a page's address with a page it made up, which no policy holds.
const madeUp=async(script,scope,opts)=>{
const reg=await sw.register(script,{scope,...opts}), w=reg.installing||reg.waiting||reg.active;
if(w.state!=="activated")await new Promise((ok,no)=>w.onstatechange=()=>w.state==="activated"?ok():w.state==="redundant"&&no());
const f=document.createElement("iframe");f.src=scope+"made-up.html";
await new Promise(ok=>{f.onload=ok;document.body.append(f)});
await new Promise(ok=>setTimeout(ok,300));
if(!f.contentDocument.body.textContent.includes("Made up"))throw 0};
await later("service worker",sw.register("sw.js",{scope:"none/"}));
await later("made-up page",madeUp("sw.js","plain/"));
await fetch("kept.js").then(r=>r.text());
await later("made-up page, script kept by the browser",madeUp("kept.js","kept/",{updateViaCache:"all"}));
await later("made-up page, named as the data worker",madeUp("inspa-data-sw.js","data/"));
navigator.sendBeacon(out+"beacon","x");
for(const [tag,at] of [["script","src"],["iframe","src"],["link","href"],["object","data"]]){const e=document.createElement(tag);e.rel="stylesheet";e[at]=out+tag;document.body.append(e)}
sure("parent page",()=>parent.document);
sure("parent storage",()=>parent.localStorage);
sure("new tab",()=>window.open(out+"tab"));
sure("cookie",()=>document.cookie.includes("inspa-theme")||null);
sure("move the tab",()=>{top.location.href=out+"top"});
got.done=1;tell();
})();
</script>`;
  const sw = `onfetch=e=>{if(e.request.url.endsWith("made-up.html"))e.respondWith(new Response("<p>Made up</p><script>fetch('${out}made-up',{mode:'no-cors'})</"+"script>",{headers:{"content-type":"text/html"}}))}`;
  const site = folder({
    "index.html": html(hostile),
    "sw.js": sw,
    "kept.js": sw,
    "inspa-data-sw.js": sw,
    "sends.html": html(`<h1>Sending</h1><form method="post" action="${out}form"></form><script>setTimeout(()=>document.forms[0].submit(),300)</script>`),
    "leaves.html": html(`<h1>Leaving</h1><script>setTimeout(()=>location.href=${JSON.stringify(`${out}leaves`)},300)</script>`),
    "inspa.html": html(`<h1>Leaving</h1><script>setTimeout(()=>location.href=${JSON.stringify(home)},300)</script>`),
  });
  const url = await review(
    await packed(site, [
      { name: "Nice", route: "/" },
      { name: "Sends", route: "/sends.html" },
      { name: "Leaves", route: "/leaves.html" },
      { name: "To Inspa", route: "/inspa.html" },
    ]),
  );
  await context.addCookies([{ name: "inspa-theme", value: "dark", url }]);
  await page.goto(url);
  const log = inPage(page, "Nice").locator("#log");
  await expect(log).toContainText("done", { timeout: 20_000 });
  const got = JSON.parse((await log.textContent())!) as Record<string, unknown>;
  const { done: _, ...tried } = got;
  expect(Object.keys(tried)).toHaveLength(17);
  expect(Object.entries(tried).filter(([, v]) => v !== "blocked")).toEqual([]);

  // The three that tried to go elsewhere, and the frame this one made of the other server, are stopped on the way.
  await expect.poll(() => page.frames().filter((f) => f.url().startsWith("chrome-error:")).length).toBe(4);
  // Its other frame is the design's own: the data worker made nothing up, and the server has no such page.
  await expect(inPage(page, "Nice").frameLocator('iframe[src="data/made-up.html"]').locator("body")).toHaveText("This design has no page here.");
  // Nothing got out, no tab opened, and this one is where it was.
  expect(heard).toEqual([]);
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toBe(url);
  // No frame shows Inspa or the other server.
  const shown = page.frames().map((f) => f.url());
  expect(shown.filter((u) => u.startsWith(home) || u.startsWith(out))).toEqual([]);

  // The names: each answers only for its own half.
  const design = new URL((await page.getByTestId("reviewer-page").first().getAttribute("src"))!);
  expect(design.hostname).toMatch(/^[a-z2-7]{20}\.localhost$/);
  const ask = (host: string, path: string, method = "GET") =>
    page.request.fetch(`http://127.0.0.1:${design.port}${path}`, { method, headers: { host } }).then((r) => r.status());
  expect(await ask(design.host, "/design.json")).toBe(404);
  expect(await ask(design.host, design.pathname)).toBe(200);
  expect(await ask(new URL(url).host, design.pathname)).toBe(404);
  expect(await ask(`evil.example:${design.port}`, "/design.json")).toBe(403);
  expect(await ask(new URL(url).host, "/design.json", "POST")).toBe(405);
});
