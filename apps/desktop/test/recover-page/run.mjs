// Observation only, for now: what the built shell does when the system ends its web view's processes.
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

async function observe(kind) {
  const start = entries().length;
  app = spawn(shell, [], {
    env: { ...process.env, INSPA_DESKTOP_CLI: fileURLToPath(new URL("launcher.mjs", import.meta.url)), PAGE_LOG: log },
    stdio: ["ignore", "ignore", "pipe"],
  });
  said = "";
  app.stderr.on("data", (d) => (said += d));
  for (
    let i = 0;
    !entries()
      .slice(start)
      .some((e) => e.event === "beat");
    i++
  ) {
    if (i > 600) throw new Error("the page never loaded");
    await sleep(200);
  }
  await sleep(3000);
  const before = processes();
  console.log(`[${kind}] web view processes: ${JSON.stringify(before)}`);
  const ended = before.filter((p) => p.what === kind);
  const at = Date.now();
  for (const p of ended) process.kill(p.pid, "SIGKILL");
  await sleep(15_000);
  const after = entries().filter((e) => e.at > at + 1000);
  console.log(
    `[${kind}] ended ${ended.length}; in the 15 s after: ${after.filter((e) => e.event === "load").length} loads, ${after.filter((e) => e.event === "beat").length} beats`,
  );
  console.log(`[${kind}] web view processes after: ${JSON.stringify(processes())}; shell running: ${app.exitCode === null}`);
  console.log(`[${kind}] the shell said: ${said}`);
  app.kill("SIGKILL");
  await sleep(3000);
}

for (const kind of windows ? ["renderer", "browser", "gpu-process"] : ["WebContent", "Networking", "GPU"])
  await observe(kind).catch((e) => console.log(`[${kind}] ${e.stack}`));
process.exit(1);
