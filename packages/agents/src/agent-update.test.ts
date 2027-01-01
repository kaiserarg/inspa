import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { updateClaudeCode } from "./agent-update.js";
import { findAgentExecutable, nodeFindAgentDeps } from "./find-agent.js";

/** A stand-in for the vendor's releases, whose programs only say their version (no test reaches the network). */
const program = (version: string) => `#!/bin/sh\necho "${version} (Claude Code)"\n`;
const MADE: Record<string, string> = {
  "2.1.40": "2026-12-01T00:00:00Z",
  "2.1.57": "2026-12-23T00:00:00Z",
  "2.1.58": "2026-12-24T00:00:00Z",
  "2.1.70": "2027-01-05T00:00:00Z",
};
let latest: string;
let served: (version: string) => string;
let asked: string[];
let server: Server;
let baseUrl: string;
let dir: string;
let dataDir: string;
let own: string;

const put = (path: string, version: string) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, program(version));
  chmodSync(path, 0o755);
};
const inUse = () => findAgentExecutable("claude", { ...nodeFindAgentDeps(dataDir), env: { PATH: join(dir, "bin") }, homeDir: dir });
const update = (path = inUse()!.path, env: NodeJS.ProcessEnv = { PATH: process.env.PATH }) =>
  updateClaudeCode({ dataDir, path, baseUrl, platform: "linux-x64", env });
/** As if hours had passed. */
const later = () => {
  const file = join(dataDir, "claude", "update.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), next: 0 }));
};

beforeEach(async () => {
  latest = "2.1.58";
  served = program;
  asked = [];
  dir = mkdtempSync(join(tmpdir(), "inspa-agent-update-"));
  dataDir = join(dir, "agents");
  own = join(dir, "bin", "claude");
  server = createServer((req, res) => {
    asked.push(req.url!);
    if (req.url === "/latest") return res.end(latest);
    const [, version = "", what] = req.url!.split("/");
    const body = served(version);
    if (what !== "manifest.json") return res.end(body);
    const checksum = createHash("sha256").update(body).digest("hex");
    res.end(JSON.stringify({ buildDate: MADE[version], platforms: { "linux-x64": { checksum } } }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  server.closeAllConnections();
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")("updateClaudeCode", () => {
  it("runs a newer copy of its own when the person's install has fallen behind, until that one changes", async () => {
    put(own, "2.1.40");
    expect(await update()).toBe(true);
    expect(inUse()).toEqual({ path: join(dataDir, "claude", "2.1.58", "claude"), source: "fetched" });
    expect(readFileSync(own, "utf8")).toBe(program("2.1.40"));
    put(own, "2.1.58 or later");
    expect(inUse()).toEqual({ path: own, source: "path" });
  });

  it("replaces the copy it fetched before", async () => {
    put(join(dataDir, "claude", "2.1.40", "claude"), "2.1.40");
    expect(await update()).toBe(true);
    latest = "2.1.70";
    later();
    expect(await update()).toBe(true);
    expect(inUse()?.path).toBe(join(dataDir, "claude", "2.1.70", "claude"));
    expect(readdirSync(join(dataDir, "claude")).sort()).toEqual(["2.1.70", "update.json"]);
  });

  it("leaves one made a day before the newest, and doesn't ask again for hours", async () => {
    put(own, "2.1.57");
    expect(await update()).toBe(false);
    expect(inUse()?.path).toBe(own);
    const before = asked.length;
    expect(await update()).toBe(false);
    expect(asked.length).toBe(before);
  });

  it("keeps the old one when the new one doesn't run here, and doesn't fetch it again", async () => {
    put(own, "2.1.40");
    served = () => "#!/bin/sh\nexit 1\n";
    expect(await update()).toBe(false);
    expect(inUse()?.path).toBe(own);
    later();
    asked = [];
    expect(await update()).toBe(false);
    expect(asked).toEqual(["/latest"]);
  });

  it("downloads once when two Inspas want it", async () => {
    put(own, "2.1.40");
    expect((await Promise.all([update(), update()])).filter(Boolean)).toHaveLength(1);
    expect(asked.filter((u) => u.endsWith("/claude"))).toHaveLength(1);
  });

  it("leaves a program someone chose, and one that must not update itself", async () => {
    put(own, "2.1.40");
    expect(await update(own, { INSPA_CLAUDE_PATH: own })).toBe(false);
    expect(await update(own, { DISABLE_AUTOUPDATER: "1" })).toBe(false);
    expect(asked).toEqual([]);
    expect(existsSync(dataDir)).toBe(false);
  });
});
