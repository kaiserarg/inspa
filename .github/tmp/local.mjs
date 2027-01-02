// The release's manifest, with its files on this machine.
import { readFileSync, writeFileSync } from "node:fs";
const [from, to] = process.argv.slice(2);
const m = JSON.parse(readFileSync(from, "utf8"));
for (const p of Object.values(m.platforms)) p.url = `http://127.0.0.1:8123/${p.url.split("/").pop()}`;
writeFileSync(to, JSON.stringify(m));
