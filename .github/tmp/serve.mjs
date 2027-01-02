import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
createServer((q, r) => {
  const f = join(process.argv[2], q.url);
  console.log(q.url);
  if (!existsSync(f)) return r.writeHead(404).end();
  const b = readFileSync(f);
  r.writeHead(200, { "content-length": b.length }).end(b);
}).listen(8123, "127.0.0.1");
