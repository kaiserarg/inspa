// The built shell's menu bar on a real Mac (.github/workflows/desktop.yml): what each menu holds, what is gray and
// which key each item has, on Home and with a tab in front; that an item asks the page; that a key the page takes never
// reaches the menu; and that Undo in a text field is the field's own. Leaves a picture of each menu in PICTURES.
//
//   node apps/desktop/test/menu-bar/run.mjs <the shell's binary> <folder for the pictures>
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [shell, pictures] = process.argv.slice(2).map((p) => resolve(p));
const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "menu-bar-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(pictures, { recursive: true });
let app;
let stderr = "";

const log = () => {
  const file = join(dir, "page.log");
  return existsSync(file)
    ? readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l))
    : [];
};
async function until(what, found) {
  for (let i = 0; i < 300; i++) {
    const got = found();
    if (got !== undefined) return got;
    assert.equal(app.exitCode, null, `the shell ended while waiting for ${what}`);
    await sleep(100);
  }
  throw new Error(`no ${what}; the page said ${JSON.stringify(log())}`);
}

const osa = (...args) => execFileSync("osascript", [here("menu.applescript"), String(app.pid), ...args], { encoding: "utf8", timeout: 60_000 }).trim();

let n = 0;
const state = (more) => ({ tab: false, editor: false, undo: false, redo: false, text: false, recent: [], ...more });
/** The page tells the shell `more`, and takes the ⌘ keys in `takes`. */
async function say(more, takes = []) {
  writeFileSync(join(dir, "say.json"), JSON.stringify({ n: ++n, state: state(more), takes }));
  await until(`state ${n}`, () => log().find((l) => l.said === n || l.refused));
  assert.deepEqual(
    log().filter((l) => l.refused),
    [],
  );
  await sleep(300);
}
/** What the page was asked since `from`. */
const asked = (from) =>
  log()
    .slice(from)
    .filter((l) => l.ask);
async function asks(what, expected) {
  const from = log().length;
  await what();
  await until(`ask for ${expected}`, () => asked(from)[0]);
  await sleep(300);
  assert.deepEqual(
    asked(from).map((l) => [l.ask, l.path]),
    [expected],
  );
}

/** Each menu's items, by name: [enabled, key as "⇧⌘W"]. */
function menus(when) {
  const all = {};
  for (const name of ["app", "File", "Edit", "View", "Window", "Help"]) {
    const out = osa("read", name, join(pictures, `${when}-${name}.png`));
    console.log(`--- ${when} ${name}\n${out}`);
    all[name] = Object.fromEntries(
      out.split("\n").map((line) => {
        const [item, enabled, char, mods] = line.split("|");
        const m = Number(mods);
        const key = char ? `${m & 4 ? "⌃" : ""}${m & 2 ? "⌥" : ""}${m & 1 ? "⇧" : ""}${m & 8 ? "" : "⌘"}${char.toUpperCase()}` : null;
        return [item, [enabled === "true", key]];
      }),
    );
  }
  return all;
}
const has = (menu, expected) => {
  for (const [item, want] of Object.entries(expected)) assert.deepEqual(menu[item], want, item);
};
const recent = [{ path: "/projects/ledger", name: "ledger" }];

writeFileSync(join(dir, "say.json"), JSON.stringify({ n: ++n, state: state({ recent }), takes: [] }));
app = spawn(shell, [], { env: { ...process.env, INSPA_DESKTOP_CLI: here("launcher.mjs"), MENU_DIR: dir }, stdio: ["ignore", "ignore", "pipe"] });
app.stderr.on("data", (d) => (stderr += d));
try {
  await until("first state", () => log().find((l) => l.said === 1 || l.refused));
  assert.deepEqual(
    log().filter((l) => l.refused),
    [],
  );
  await sleep(2000);

  const home = menus("home");
  has(home.app, { "Settings…": [true, "⌘,"] });
  has(home.File, { "Open…": [true, null], "Open Recent": [true, null], "Close Tab": [false, null], "Close Window": [true, "⌘W"] });
  has(home.Edit, { Undo: [false, "⌘Z"], Redo: [false, "⇧⌘Z"] });
  has(home.View, { Home: [false, "⇧⌘H"] });
  has(home.Help, { "Inspa Help": [true, null], Documentation: [true, null], "Keyboard Shortcuts": [false, null], "Report a Problem…": [true, null] });

  await asks(() => osa("click", "app", "Settings…"), ["settings", null]);
  await asks(() => osa("click", "File", "Open…"), ["open", null]);
  await asks(() => osa("click", "File", "Open Recent", "ledger"), ["recent", recent[0].path]);
  await asks(() => osa("click", "Help", "Report a Problem…"), ["report", null]);
  await asks(() => osa("key", ","), ["settings", null]);

  await say({ tab: true, editor: true, undo: true, redo: true, recent }, [",", "w"]);
  const tab = menus("tab");
  has(tab.File, { "Close Tab": [true, "⌘W"], "Close Window": [true, "⇧⌘W"] });
  has(tab.Edit, { Undo: [true, "⌘Z"], Redo: [true, "⇧⌘Z"] });
  has(tab.View, { Home: [true, "⇧⌘H"] });
  has(tab.Help, { "Keyboard Shortcuts": [true, null] });
  await asks(() => osa("click", "File", "Close Tab"), ["close-tab", null]);
  await asks(() => osa("click", "View", "Home"), ["home", null]);
  await asks(() => osa("click", "Edit", "Undo"), ["undo", null]);
  await asks(() => osa("click", "Help", "Keyboard Shortcuts"), ["shortcuts", null]);
  await asks(() => osa("click", "Help", "Inspa Help"), ["help", null]);
  // A key the page takes never reaches the menu.
  for (const key of [",", "w"]) {
    const from = log().length;
    osa("key", key);
    await until(`the page's own ⌘${key}`, () =>
      log()
        .slice(from)
        .find((l) => l.key === key),
    );
    await sleep(700);
    assert.deepEqual(asked(from), [], `⌘${key} did two things`);
  }

  // In a text field Undo is the field's own, from the menu and from the key.
  await say({ tab: true, editor: true, undo: true, redo: true, text: true, recent });
  for (const undo of [() => osa("click", "Edit", "Undo"), () => osa("key", "z")]) {
    let from = log().length;
    osa("type", "abc");
    await until("typing", () =>
      log()
        .slice(from)
        .find((l) => l.typed?.endsWith("abc")),
    );
    from = log().length;
    undo();
    await until("the field's own undo", () =>
      log()
        .slice(from)
        .find((l) => l.typed !== undefined && !l.typed.endsWith("abc")),
    );
    assert.deepEqual(asked(from), []);
  }
  console.log("the menu bar does what it says");
} catch (error) {
  // The picture is a help, not the test: without one the first error is still the one to see.
  spawnSync("screencapture", ["-x", join(pictures, "failed.png")]);
  console.error(stderr);
  throw error;
} finally {
  app.kill("SIGKILL");
}
