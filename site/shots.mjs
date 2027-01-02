#!/usr/bin/env node
// Takes the website's screenshots (media/app-*.webp) again: opens the flower shop (./shop) in the built app with the fake
// agent and a stand-in Inspa Cloud, on a throwaway copy with its own home folder, so nothing of yours is in a picture.
//
//   npm run build && (cd site && npm ci) && node site/shots.mjs [name ...]
//
// Every picture is 2400 × 1500. A closer one shows less of a 1200 × 750 window at a higher density (never under 2).
// Names the pictures it could not take and exits 1.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startFakeCloud } from "../e2e/fake-cloud.ts";
import { git } from "../e2e/inspa-process.ts";
import { loadPlaywright, startInspa, stopInspa } from "../scripts/compat/lib/measure.mjs";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const WINDOW = { width: 1200, height: 750 };
const WIDTH = 2400;

// --- the copy -------------------------------------------------------------------------------------------------------

const home = mkdtempSync(join(tmpdir(), "inspa-shots-"));
const dir = join(home, "pollen");

function write(file, text) {
  mkdirSync(join(dir, file, ".."), { recursive: true });
  writeFileSync(join(dir, file), text);
}
const change = (file, from, to) => write(file, readFileSync(join(dir, file), "utf8").replaceAll(from, to));

function makeShop() {
  cpSync(at("shop"), dir, { recursive: true });
  // The home page's copy keeps its pages in memory; here each has an address, so the canvas finds them.
  change("src/main.jsx", "MemoryRouter", "BrowserRouter");
  // Orders come from a server here, so the page has states to look at.
  change(
    "src/pages/Orders.jsx",
    'import Nav from "../components/Nav.jsx";',
    'import { useEffect, useState } from "react";\nimport Nav from "../components/Nav.jsx";',
  );
  change(
    "src/pages/Orders.jsx",
    "export default function Orders() {\n",
    `export default function Orders() {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    fetch("/api/orders")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setOrders, () => setError(true));
  }, []);
  if (error) return <p className="page">Couldn't load your orders.</p>;
  if (!orders) return <p className="page">Loading your orders…</p>;
  if (orders.length === 0) return <p className="page">No orders yet.</p>;
`,
  );
  change("src/pages/Orders.jsx", "{ROWS.map(", "{orders.map(");
  const rows = /const ROWS = (\[[\s\S]*?\n\]);/.exec(readFileSync(join(dir, "src/pages/Orders.jsx"), "utf8"))[1];
  change("src/pages/Orders.jsx", `const ROWS = ${rows};\n\n`, "");
  write(
    "vite.config.js",
    `import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const ORDERS = ${rows};

const orders = {
  name: "orders",
  configureServer: (server) => {
    server.middlewares.use("/api/orders", (_, res) => res.setHeader("content-type", "application/json").end(JSON.stringify(ORDERS)));
  },
};

export default defineConfig({ plugins: [react(), orders] });
`,
  );
  const { dependencies, devDependencies } = JSON.parse(readFileSync(at("package.json"), "utf8"));
  const pick = (...names) => Object.fromEntries(names.map((n) => [n, devDependencies?.[n] ?? dependencies[n]]));
  write(
    "package.json",
    JSON.stringify(
      {
        name: "pollen",
        private: true,
        type: "module",
        scripts: { dev: "vite" },
        dependencies: pick("react", "react-dom", "react-router-dom"),
        devDependencies: pick("vite", "@vitejs/plugin-react"),
      },
      null,
      2,
    ),
  );
  const skill = (name, description) => write(`.claude/skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: ${description}\n---\n${description}.\n`);
  skill("forms", "How a form should look and behave: labels above, one column, errors next to the field");
  skill("our-voice", "When you write or change words on a page");
  write(".gitignore", "node_modules\n.inspa\n");
  symlinkSync(at("node_modules"), join(dir, "node_modules"), "junction");
  writeFileSync(join(home, ".gitconfig"), "[user]\n  name = Pollen\n  email = shop@pollen.invalid\n");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "The flower shop", "--no-gpg-sign");
}

/** The fake agent, taught the one request the pictures show: three versions of the home page, each a page of its own. */
function teachAgent() {
  const fake = pathToFileURL(at("../packages/core/dist/agent/fake.js")).href;
  const file = join(home, "agent.mjs");
  writeFileSync(
    file,
    `import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FakeAgent } from ${JSON.stringify(fake)};

const VERSIONS = [
  ["Sunny", "sun", "Sow something sunny"],
  ["Pink", "pink", "Flowers that show off"],
  ["Sky", "sky", "Blue skies, loud beds"],
];
const run = FakeAgent.prototype.run;
FakeAgent.prototype.run = async function (task, opts) {
  if (!task.prompt.includes("three versions of the home page")) return run.call(this, task, opts);
  const changed = [];
  const put = (file, text) => {
    opts.beforeWrite?.(file);
    writeFileSync(join(opts.cwd, file), text);
    opts.onEvent?.({ type: "file-changed", message: "Wrote " + file, file });
    changed.push(file);
  };
  const read = (file) => readFileSync(join(opts.cwd, file), "utf8");
  for (const [name, color, title] of VERSIONS) {
    const page = read("src/pages/Home.jsx").replace("function Home()", "function " + name + "()");
    put("src/pages/" + name + ".jsx", page.replace("page-green", "page-" + color).replace("Grow something loud", title));
  }
  let main = read("src/main.jsx");
  for (const [name] of VERSIONS) {
    main = 'import ' + name + ' from "./pages/' + name + '.jsx";\\n' + main;
    main = main.replace('<Route path="/seeds"', '<Route path="/' + name.toLowerCase() + '" element={<' + name + ' />} />\\n        <Route path="/seeds"');
  }
  put("src/main.jsx", main);
  return { changedFiles: changed, summary: "Here are three versions of the home page: Sunny, Pink and Sky. Your home page is as it was.", mode: "open", announced: true };
};
`,
  );
  return pathToFileURL(file).href;
}

// --- the pictures ---------------------------------------------------------------------------------------------------

/** The pictures show the app as people run it: where it names the fake agent, they say Claude Code. */
const asClaudeCode = (page) =>
  page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (node.nodeValue.includes("Fake agent")) node.nodeValue = node.nodeValue.replaceAll("Fake agent", "Claude Code");
  });

/** What the chat's model menu shows with Claude Code signed in; the fake agent has no models of its own. */
async function withClaudeModels(page) {
  const efforts = ["low", "medium", "high", "xhigh", "max"];
  const model = (id, name, hint) => ({ id, name, hint, efforts, effort: "high" });
  await page.route("**/api/settings*", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const claude = json.providers.find((p) => p.id === "claude");
    claude.label = "Claude Code";
    claude.models = [model("opus", "Opus 5.6", "Most capable"), model("sonnet", "Sonnet 5.6", "Everyday work"), model("haiku", "Haiku 5.5", "Fastest")];
    claude.usual = "sonnet";
    json.providers = [claude];
    json.resolved = { ...json.resolved, provider: "claude", edit: "sonnet" };
    await route.fulfill({ response, json });
  });
}

/**
 * Each scene is one fresh window, `width` CSS px of which end up in its pictures. `take(name, ...things)` saves the part
 * around those things. They run in this order: the ones that change the project come last.
 */
const SCENES = [
  {
    names: ["overview", "pages", "library"],
    width: 1200,
    async run({ page, t, take, wait }) {
      await take("overview");
      await t("rail-pages").click();
      await wait(1000);
      await take("pages");
      await t("rail-assets").click();
      const popup = page
        .context()
        .waitForEvent("page", { timeout: 5000 })
        .catch(() => null);
      await page.getByRole("button", { name: "Open library" }).click();
      const library = (await popup) ?? page;
      await library.getByText("Spacing and corners").waitFor();
      await wait(2000);
      await take("library", [], library);
    },
  },
  {
    names: ["agents"],
    width: 960,
    async run({ page, t, take, wait }) {
      await t("rail-settings").click();
      await t("editor-menu-agents").click();
      await page.getByText("Another agent").waitFor();
      await wait(1500);
      await take("agents", [t("agents")]);
    },
  },
  {
    names: ["skills", "mcp-servers"],
    width: 1200,
    async run({ page, t, take, wait }) {
      await t("rail-extras").click();
      await page.getByText("our-voice").waitFor();
      await wait(800);
      await take("skills");
      await t("extras-add-server").click();
      await page.getByText("Linear", { exact: true }).click();
      await wait(1000);
      await take("mcp-servers");
    },
  },
  {
    names: ["agent"],
    width: 600,
    before: withClaudeModels,
    async run({ page, t, take, wait }) {
      await t("composer-agent").click();
      await page.getByText("Haiku 5.5").waitFor();
      await wait(800);
      await take("agent", [page.getByText("Haiku 5.5"), t("composer")]);
    },
  },
  {
    names: ["where"],
    width: 800,
    before: withClaudeModels,
    async run({ page, t, take, wait }) {
      await t("composer-where").click();
      await page.getByText("Ask before edits").waitFor();
      await wait(800);
      await take("where", [page.getByText("Ask before edits"), t("composer")]);
    },
  },
  {
    names: ["comment"],
    width: 800,
    async run({ page, t, take, wait }) {
      const orders = await page.locator('[data-testid="editor-frame"][aria-label$=", /orders"] [data-testid="editor-frame-body"]').boundingBox();
      await t("composer-tool-comment").click();
      await page.mouse.click(orders.x + orders.width * 0.3, orders.y + orders.height * 0.35);
      await wait(800);
      await page.keyboard.type("Can the newest order sit on top, with its flowers?");
      await wait(800);
      await take("comment", [{ boundingBox: async () => orders }]);
    },
  },
  {
    names: ["states"],
    width: 960,
    async run({ page, t, take, wait }) {
      await page.locator('[data-testid="editor-frame"][aria-label$=", /orders"] [data-testid="editor-frame-expand"]').click();
      await wait(2500);
      await t("open-page-state").click();
      await page.getByText("New state").waitFor();
      await wait(2500);
      await t("rail-chat").click();
      await wait(1000);
      if (!(await page.getByText("New state").isVisible())) await t("open-page-state").click();
      await page.getByText("Loading", { exact: true }).waitFor();
      await page.getByText("Error", { exact: true }).waitFor();
      await wait(1000);
      await take("states", [t("open-page-state"), page.getByText("New state")]);
    },
  },
  {
    names: ["share"],
    width: 800,
    async run({ page, t, take, wait, cloud }) {
      await t("editor-share").click();
      await t("share-place").getByRole("radio", { name: "Inspa Cloud" }).click();
      const popup = page.context().waitForEvent("page");
      await t("share-sign-in").click();
      await (await popup).close();
      cloud.allowed = true;
      await t("share-create").waitFor({ timeout: 20_000 });
      await wait(1000);
      await take("share", [t("editor-share-pop")]);
    },
  },
  {
    names: ["versions", "designs", "export"],
    width: 1200,
    async run({ page, t, take, wait }) {
      await t("composer-input").click();
      await page.keyboard.type("Try three versions of the home page");
      await page.keyboard.press("Enter");
      await page.getByText("Here are three versions").waitFor({ timeout: 60_000 });
      await page.locator('[data-testid="editor-frame"][aria-label$=", /sky"]').waitFor({ timeout: 60_000 });
      // A fresh look at the canvas lays every page out in view.
      await page.reload();
      await page.locator('[data-testid="editor-frame"][aria-label$=", /sky"]').waitFor({ timeout: 60_000 });
      await wait(15_000);
      await page.keyboard.press("Shift+1");
      await wait(3000);
      await take("versions");
      await t("editor-session").click();
      await page.getByText("Designs in Pollen").waitFor();
      await wait(1500);
      await take("designs", [t("editor-session"), page.getByRole("button", { name: "Delete" })]);
      await page.keyboard.press("Escape");
      await t("editor-handoff").click();
      await t("export-zip").waitFor();
      await wait(800);
      await take("export", [t("editor-export-pop"), t("editor-handoff")]);
    },
  },
  {
    names: ["sizes"],
    width: 1200,
    async run({ page, t, take, wait }) {
      await page.locator('[data-testid="editor-frame-expand"]').first().click();
      await wait(2000);
      await t("open-page-size").click();
      await page.getByText("Phone", { exact: true }).click();
      await wait(2000);
      await t("composer-tool-edit").click();
      await wait(2000);
      await page.locator('[data-testid="editor-frame"] iframe.ed-app').first().contentFrame().locator(".hero-title").click({ force: true });
      await t("editor-sizes").waitFor();
      await wait(1500);
      await take("sizes");
    },
  },
  {
    names: ["draw", "composer"],
    width: 600,
    before: withClaudeModels,
    async run({ page, t, take, wait }) {
      // Back to the original app: six pages, large enough to draw on.
      await t("editor-session").click();
      await page.getByText("As it is on main").click();
      await wait(8000);
      const journal = await page.locator('[data-testid="editor-frame"][aria-label$=", /journal"] [data-testid="editor-frame-body"]').boundingBox();
      const spot = { x: journal.x + journal.width * 0.71, y: journal.y + journal.height * 0.5 };
      await page.keyboard.press("d");
      await t("composer-draw-strip").waitFor();
      await page.mouse.move(spot.x + 44, spot.y);
      await page.mouse.down();
      for (let a = 0; a <= 6.5; a += 0.25) await page.mouse.move(spot.x + 44 * Math.cos(a), spot.y + 44 * Math.sin(a));
      await page.mouse.up();
      await t("composer-draw-done").click();
      await page.mouse.click(spot.x + 44, spot.y);
      const add = t("drawing-add");
      await add.waitFor();
      await wait(800);
      await take("draw", [add, { boundingBox: async () => journal }]);
      await add.click();
      await t("composer-input").click();
      await page.keyboard.type("Make this one a cornflower");
      await page.keyboard.press("Escape");
      await wait(800);
      await take("composer", [t("composer")]);
    },
  },
];

/** The part of the window to keep: `width` wide, around `things`, without leaving the window. The whole of it for none. */
async function clipAround(things, width) {
  const height = (width * WINDOW.height) / WINDOW.width;
  const boxes = await Promise.all(things.map((thing) => thing.boundingBox()));
  if (boxes.some((b) => !b)) throw new Error("something to show is not on screen");
  const middle = (low, high, size, all) => {
    if (!boxes.length) return 0;
    const centre = (Math.min(...boxes.map((b) => b[low])) + Math.max(...boxes.map((b) => b[low] + b[high]))) / 2;
    return Math.round(Math.max(0, Math.min(all - size, centre - size / 2)));
  };
  return { x: middle("x", "width", width, WINDOW.width), y: middle("y", "height", height, WINDOW.height), width, height };
}

async function asWebp(converter, png) {
  const url = await converter.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
    canvas.getContext("2d").drawImage(img, 0, 0);
    return canvas.toDataURL("image/webp", 0.9);
  }, png.toString("base64"));
  return Buffer.from(url.split(",")[1], "base64");
}

const asked = process.argv.slice(2);
const wanted = new Set(asked.length ? asked : SCENES.flatMap((s) => s.names));
const taken = new Set();
let inspa;
let browser;
let cloud;
try {
  makeShop();
  cloud = await startFakeCloud();
  inspa = await startInspa(dir, {
    env: {
      HOME: home,
      INSPA_CONFIG_DIR: join(home, "config"),
      INSPA_CLOUD_URL: cloud.url,
      INSPA_SKIP_BROWSER_CHECK: "0",
      NODE_OPTIONS: `--import=${teachAgent()}`,
    },
  });
  browser = await loadPlaywright().chromium.launch();
  const converter = await browser.newPage();
  let warm = false;
  for (const scene of SCENES.filter((s) => s.names.some((n) => wanted.has(n)))) {
    const context = await browser.newContext({ viewport: WINDOW, deviceScaleFactor: WIDTH / scene.width, colorScheme: "light" });
    context.setDefaultTimeout(15_000);
    try {
      const page = await context.newPage();
      await scene.before?.(page);
      const t = (id) => page.getByTestId(id).first();
      const wait = (ms) => page.waitForTimeout(ms);
      await page.goto(inspa.url);
      await t("editor-frame").waitFor({ timeout: 60_000 });
      // The first look also takes the pictures of the pages.
      await wait(warm ? 5000 : 20_000);
      warm = true;
      await t("editor-hint-edit")
        .getByRole("button")
        .click({ timeout: 2000 })
        .catch(() => {});
      const note = page.getByText("To change more than words").locator("..").getByRole("button");
      await note.click({ timeout: 1000 }).catch(() => {});
      const take = async (name, things = [], from = page) => {
        await asClaudeCode(from);
        const clip = await clipAround(things, scene.width);
        const png = await from.screenshot({ clip, animations: "disabled" });
        if (!wanted.has(name)) return;
        writeFileSync(at(`media/app-${name}.webp`), await asWebp(converter, png));
        taken.add(name);
        console.log(`took app-${name}.webp`);
      };
      await scene.run({ page, t, take, wait, cloud });
    } catch (err) {
      console.error(`${scene.names.join(", ")}: ${String(err.message ?? err).split("\n")[0]}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  if (inspa) await stopInspa(inspa.child);
  cloud?.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}

const failed = [...wanted].filter((name) => !taken.has(name));
if (failed.length) {
  console.error(`Failed: ${failed.map((n) => `app-${n}.webp`).join(", ")}`);
  process.exitCode = 1;
}
