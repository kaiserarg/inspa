import { readFileSync, writeFileSync } from "node:fs";
const [key, out] = process.argv.slice(2);
writeFileSync(
  out,
  JSON.stringify({
    plugins: {
      updater: { pubkey: readFileSync(key, "utf8").trim(), endpoints: ["http://127.0.0.1:8123/latest.json"], dangerousInsecureTransportProtocol: true },
    },
  }),
);
