// Stands in for `inspa desktop` in the Windows drag test (drag.ps1): serves page.html on loopback, prints the one
// line the shell waits for, and writes what the page reports to DRAG_LOG, one JSON object a line.
import { appendFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";

const page = readFileSync(new URL("./page.html", import.meta.url));
const server = createServer((req, res) => {
  if (req.method !== "POST") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    appendFileSync(process.env.DRAG_LOG, `${body}\n`);
    res.end();
  });
});
server.listen(0, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${server.address().port}/`;
  process.stdout.write(`${JSON.stringify({ url, token: "drag-test", pid: process.pid })}\n`);
});
// The shell keeps this end open for as long as it runs.
process.stdin.on("end", () => process.exit(0)).resume();
