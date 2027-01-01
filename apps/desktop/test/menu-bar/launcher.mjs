// Stands in for `inspa desktop` in the menu bar test (run.mjs): one page that tells the shell what MENU_DIR/say.json
// says, as Inspa's window does, and writes to MENU_DIR/page.log what the menu asks of it and what is typed in it.
import { appendFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const page = `<!doctype html><title>Menu</title><p>The menu bar test.</p><input id="field" aria-label="field"><script>
const post = (line) => fetch("/", { method: "POST", body: JSON.stringify(line) });
const field = document.getElementById("field");
let takes = [];
let said = "";
window.__inspaMenu = (ask, path) => post({ ask, path });
field.addEventListener("input", () => post({ typed: field.value }));
// As the editor does with its own keys: taken here, they never reach the menu.
addEventListener("keydown", (e) => {
  if (e.metaKey && takes.includes(e.key)) { e.preventDefault(); post({ key: e.key }); }
});
setInterval(async () => {
  const text = await (await fetch("/say")).text();
  if (text === said) return;
  said = text;
  const say = JSON.parse(text);
  takes = say.takes;
  if (say.state.text) field.focus(); else field.blur();
  try {
    await window.__TAURI__.core.invoke("menu_state", { state: say.state });
    post({ said: say.n });
  } catch (e) {
    post({ refused: String(e) });
  }
}, 100);
</script>`;

const server = createServer((req, res) => {
  if (req.method !== "POST") {
    const say = req.url === "/say";
    res.writeHead(200, { "content-type": say ? "application/json" : "text/html; charset=utf-8" });
    return res.end(say ? readFileSync(join(process.env.MENU_DIR, "say.json")) : page);
  }
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    appendFileSync(join(process.env.MENU_DIR, "page.log"), `${body}\n`);
    res.end();
  });
});
server.listen(0, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${server.address().port}/`;
  process.stdout.write(`${JSON.stringify({ url, token: "menu-test", pid: process.pid })}\n`);
});
// The shell keeps this end open for as long as it runs.
process.stdin.on("end", () => process.exit(0)).resume();
