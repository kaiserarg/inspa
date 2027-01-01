// The built shell opens where it was left, on a real desktop (.github/workflows/desktop.yml): start, resize, quit,
// start; the same maximized; and once with the saved place on a screen that isn't there. The window is moved and read
// from outside, by window.ps1 on Windows and window.applescript on macOS.
//
//   node apps/desktop/test/window-place/run.mjs <the shell's binary>
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const shell = process.argv[2];
const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const windows = process.platform === "win32";
const data = windows ? process.env.APPDATA : join(homedir(), "Library", "Application Support");
const stateFile = join(data, "app.inspa.desktop", ".window-state.json");
const log = join(mkdtempSync(join(tmpdir(), "window-place-")), "page.log");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let app;
let said = "";

function outside(todo, rect) {
  const at = rect ? [rect.x, rect.y, rect.w, rect.h].map(String) : [];
  if (windows) {
    const named = rect ? ["-X", at[0], "-Y", at[1], "-W", at[2], "-H", at[3]] : [];
    const out = execFileSync(
      "powershell",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", here("window.ps1"), "-ProcessId", String(app.pid), "-Do", todo, ...named],
      { encoding: "utf8", timeout: 60_000 },
    );
    return out.trim() ? JSON.parse(out) : null;
  }
  const out = execFileSync("osascript", [here("window.applescript"), String(app.pid), todo, ...at], { encoding: "utf8", timeout: 60_000 }).trim();
  if (!out) return null;
  const [x, y, w, h, sw, sh] = out.split(",").map(Number);
  return { x, y, w, h, screen: { x: 0, y: 0, w: sw, h: sh } };
}

const pages = () =>
  existsSync(log)
    ? readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l))
    : [];

async function start() {
  const before = pages().length;
  app = spawn(shell, [], { env: { ...process.env, INSPA_DESKTOP_CLI: here("launcher.mjs"), PLACE_LOG: log }, stdio: ["ignore", "ignore", "pipe"] });
  app.stderr.on("data", (d) => (said += d));
  for (let i = 0; pages().length === before; i++) {
    if (i > 600 || app.exitCode !== null) throw new Error("the page never loaded");
    await sleep(200);
  }
  await sleep(2000);
  return outside("read");
}

async function quit() {
  const gone = new Promise((r) => app.once("exit", r));
  outside("quit");
  if ((await Promise.race([gone.then(() => "gone"), sleep(30_000)])) !== "gone") throw new Error("the shell did not quit");
}

const failed = [];
const check = (ok, what) => {
  console.log(`${ok ? "ok" : "FAILED"}: ${what}`);
  if (!ok) failed.push(what);
};
const same = (a, b) => ["x", "y", "w", "h"].every((k) => Math.abs(a[k] - b[k]) <= 2);
const show = (r) => `${r.w} x ${r.h} at ${r.x},${r.y}`;

try {
  rmSync(stateFile, { force: true });
  const first = await start();
  console.log(`first start: ${show(first)} on a screen of ${first.screen.w} x ${first.screen.h}`);
  const answers = pages()[0];
  check(
    Object.values(answers).every((a) => a !== "allowed"),
    `the page may not use the window-state plugin: ${JSON.stringify(answers)}`,
  );

  const clamp = (n, low, high) => Math.max(low, Math.min(n, high));
  const wanted = { x: 60, y: 60, w: clamp(first.screen.w - 200, 1060, 1180), h: clamp(first.screen.h - 200, 680, 740) };
  const resized = outside("set", wanted);
  check(!same(resized, first), `resized to ${show(resized)}`);
  await quit();
  check(existsSync(stateFile), "its place was written");

  const second = await start();
  check(same(second, resized), `opens where it was left: ${show(second)}, left at ${show(resized)}`);

  const zoomed = outside("zoom");
  check(!same(zoomed, second), `maximized to ${show(zoomed)}`);
  await quit();
  const third = await start();
  check(same(third, zoomed), `opens maximized again: ${show(third)}`);
  const restored = outside("zoom");
  check(same(restored, resized), `and goes back to the size before: ${show(restored)}`);
  await quit();

  // A screen that isn't there any more.
  const state = JSON.parse(readFileSync(stateFile, "utf8"));
  Object.assign(state.main, { x: 30000, y: 200, prev_x: 30000, prev_y: 200, maximized: false });
  writeFileSync(stateFile, JSON.stringify(state));
  const lost = await start();
  const s = lost.screen;
  // Windows' unseen border may hang over by a few pixels.
  check(
    lost.x >= s.x - 16 && lost.y >= s.y - 2 && lost.x + lost.w <= s.x + s.w + 16 && lost.y + lost.h <= s.y + s.h + 16,
    `a window left on a screen that is gone is on this one: ${show(lost)}`,
  );
  check(lost.w >= 1024 && lost.h >= 640, "and not under the smallest size");
  await quit();
} catch (e) {
  failed.push(e.message);
  console.log(e.stack);
} finally {
  if (app?.exitCode === null) app.kill();
  console.log("--- what the shell said");
  console.log(said.split("\n").slice(-60).join("\n"));
  if (existsSync(stateFile)) console.log(readFileSync(stateFile, "utf8"));
}
for (const what of failed) console.log(`::error::${what}`);
process.exit(failed.length ? 1 : 0);
