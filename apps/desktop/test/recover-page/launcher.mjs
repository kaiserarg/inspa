// Stands in for `inspa desktop` in the dead-page test (run.mjs): serves one page on loopback and prints the line the
// shell waits for. The page writes to PAGE_LOG that it loaded, and then that it is still there, twice a second; so does
// this process, once, that it started.
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

const note = (entry) => appendFileSync(process.env.PAGE_LOG, `${JSON.stringify({ at: Date.now(), ...entry })}\n`);
const page = `<!doctype html><title>Inspa test page</title><p>The dead page test.</p><script>
const id = Math.random().toString(36).slice(2);
const say = (event) => fetch("/", { method: "POST", body: JSON.stringify({ event, id, path: location.pathname + location.search }) });
say("load");
setInterval(() => say("beat"), 500);
</script>`;

const server = createServer((req, res) => {
  if (req.method !== "POST") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    note(JSON.parse(body));
    res.end();
  });
});
server.listen(0, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${server.address().port}/`;
  note({ event: "launcher", pid: process.pid });
  process.stdout.write(`${JSON.stringify({ url, token: "page-test", pid: process.pid })}\n`);
});
// The shell keeps this end open for as long as it runs.
process.stdin.on("end", () => process.exit(0)).resume();
