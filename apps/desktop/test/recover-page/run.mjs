// The built shell brings a dead page back (.github/workflows/desktop.yml): its web view's process is ended from outside,
// as the system would; the page loads again by itself; ended again at once, the plain page shows, and Enter on its
// Reload button (which has focus) brings the page back. On Windows WebView2's browser process too.
//
//   node apps/desktop/test/recover-page/run.mjs <the shell's binary>
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const shell = process.argv[2];
const windows = process.platform === "win32";
const log = join(mkdtempSync(join(tmpdir(), "recover-page-")), "page.log");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const entries = () =>
  existsSync(log)
    ? readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l))
    : [];
let app;
let said = "";

const ps = (script) => execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" }).trim();

/** The web view's processes: [{pid, what}]. */
function processes() {
  if (!windows) {
    const out = execFileSync("ps", ["-Ao", "pid=,command="], { encoding: "utf8" });
    return out
      .split("\n")
      .filter((l) => l.includes("com.apple.WebKit."))
      .map((l) => ({ pid: Number(l.trim().split(/\s+/)[0]), what: /com\.apple\.WebKit\.(\w+)/.exec(l)[1] }));
  }
  const out = ps(
    `$all = Get-CimInstance Win32_Process; $ids = @(${app.pid}); for ($i = 0; $i -lt 4; $i++) { $ids += @($all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | ForEach-Object ProcessId) }; $all | Where-Object { $ids -contains $_.ProcessId -and $_.Name -eq 'msedgewebview2.exe' } | ForEach-Object { "$($_.ProcessId) $(if ($_.CommandLine -match '--type=([\\w-]+)') { $Matches[1] } else { 'browser' })" }`,
  );
  return out
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => ({ pid: Number(l.split(" ")[0]), what: l.split(" ")[1] }));
}

const of = (from, event) =>
  entries()
    .slice(from)
    .filter((e) => e.event === event);

/** Waits up to `seconds` for `ok` of what was logged since `from`. */
async function seen(from, ok, seconds) {
  for (let i = 0; i < seconds * 5; i++) {
    if (ok(entries().slice(from))) return true;
    await sleep(200);
  }
  return false;
}

const loadedAndBeating = (since) => since.some((e) => e.event === "load") && since.filter((e) => e.event === "beat").length >= 3;

function end(what) {
  const found = processes().filter((p) => p.what === what);
  if (!found.length) throw new Error(`no ${what} process to end: ${JSON.stringify(processes())}`);
  // On the Mac the list can hold a web view of the system's own, which may not be ended: ours is among the rest.
  let ended = 0;
  for (const p of found) {
    try {
      process.kill(p.pid, "SIGKILL");
      ended++;
    } catch (e) {
      console.log(`could not end ${p.pid}: ${e.code}`);
    }
  }
  if (!ended) throw new Error(`no ${what} process could be ended`);
}

/** The Enter key to the window, which is in front. */
function pressEnter() {
  if (windows) ps(`$s = New-Object -ComObject WScript.Shell; [void]$s.AppActivate(${app.pid}); Start-Sleep -Milliseconds 500; $s.SendKeys('{ENTER}')`);
  else
    execFileSync("osascript", [
      "-e",
      `tell application "System Events"\nset frontmost of (first process whose unix id is ${app.pid}) to true\ndelay 0.5\nkey code 36\nend tell`,
    ]);
}

const failed = [];
const check = (ok, what) => {
  console.log(`${ok ? "ok" : "FAILED"}: ${what}`);
  if (!ok) failed.push(what);
};

async function withShell(test) {
  const from = entries().length;
  app = spawn(shell, [], {
    env: { ...process.env, INSPA_DESKTOP_CLI: fileURLToPath(new URL("launcher.mjs", import.meta.url)), PAGE_LOG: log },
    stdio: ["ignore", "ignore", "pipe"],
  });
  app.stderr.on("data", (d) => (said += d));
  try {
    if (!(await seen(from, loadedAndBeating, 120))) throw new Error("the page never loaded");
    await sleep(2000);
    await test(from);
    check(of(from, "launcher").length === 1 && app.exitCode === null, "the app and its launcher went on");
  } catch (e) {
    failed.push(e.message);
    console.log(e.stack);
  } finally {
    app.kill("SIGKILL");
    await sleep(3000);
  }
}

const page = windows ? "renderer" : "WebContent";

await withShell(async (from) => {
  const first = of(from, "load")[0];
  let at = entries().length;
  end(page);
  check(await seen(at, loadedAndBeating, 30), "the page's process ended: the page loaded again by itself");
  check(of(at, "load")[0]?.path === first.path, "the page that was open");

  await sleep(3000);
  at = entries().length;
  end(page);
  await sleep(10_000);
  check(of(at, "load").length === 0, "ended again within a minute: not loaded again by itself");
  check(said.includes("(2 so far): Ask"), "the plain page was asked for");

  at = entries().length;
  pressEnter();
  check(await seen(at, loadedAndBeating, 30), "Reload on the plain page brings the page back");
});

if (windows) {
  await withShell(async () => {
    const at = entries().length;
    end("browser");
    check(await seen(at, loadedAndBeating, 60), "WebView2's browser process ended: a new window with the page");
  });
}

console.log("--- what the shell said");
console.log(said.split("\n").slice(-60).join("\n"));
for (const what of failed) console.log(`::error::${what}`);
process.exit(failed.length ? 1 : 0);
