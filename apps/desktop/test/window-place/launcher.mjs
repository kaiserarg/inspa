// Stands in for `inspa desktop` in the window test (run.mjs): serves one page on loopback and prints the line the
// shell waits for. The page asks for the window-state plugin's commands, which no page may have, and writes what came
// of it to PLACE_LOG.
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

const page = `<!doctype html><title>Window</title><p>The window test.</p><script>
(async () => {
  const answers = {};
  for (const name of ["save_window_state", "restore_state"]) {
    try {
      await window.__TAURI__.core.invoke("plugin:window-state|" + name, { label: "main", flags: 7 });
      answers[name] = "allowed";
    } catch (e) {
      answers[name] = String(e);
    }
  }
  await fetch("/", { method: "POST", body: JSON.stringify(answers) });
})();
</script>`;

const server = createServer((req, res) => {
  if (req.method !== "POST") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    appendFileSync(process.env.PLACE_LOG, `${body}\n`);
    res.end();
  });
});
server.listen(0, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${server.address().port}/`;
  process.stdout.write(`${JSON.stringify({ url, token: "window-test", pid: process.pid })}\n`);
});
// The shell keeps this end open for as long as it runs.
process.stdin.on("end", () => process.exit(0)).resume();
