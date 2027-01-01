// Who holds a project's lock: this project's Inspa, or a program that was given an old Inspa's process number.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acquireProjectLock, lockFile, ProjectLockedError } from "@inspa/core";
import { holderIsInspa, openElsewhere } from "./lock-holder.js";

const root = realpathSync(mkdtempSync(path.join(tmpdir(), "inspa-lock-holder-")));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const servers: Server[] = [];
afterEach(() => void servers.splice(0).map((s) => s.close()));

async function serve(at: string): Promise<string> {
  const server = createServer((_req, res) => res.end(JSON.stringify({ root: at })));
  servers.push(server);
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}
const NOBODY = "http://127.0.0.1:1/";
const now = () => new Date().toISOString();
const lock = (url?: string, startedAt = now()) => ({ pid: process.ppid, startedAt, ...(url ? { url } : {}) });

describe("holderIsInspa", () => {
  it("is the Inspa that answers for this project, also while a design is open", async () => {
    expect(await holderIsInspa(root, lock(await serve(root)))).toBe(true);
    expect(await holderIsInspa(root, lock(await serve(path.join(root, ".inspa", "designs", "a"))))).toBe(true);
  });

  it("is not another project's Inspa, another server, or a program that doesn't answer", async () => {
    expect(await holderIsInspa(root, lock(await serve(`${root}-other`)))).toBe(false);
    expect(await holderIsInspa(root, lock(NOBODY))).toBe(false);
  });

  it("before it has an address: goes by the program's name, and not for ever", async () => {
    expect(await holderIsInspa(root, lock(), async () => "svchost.exe")).toBe(false);
    expect(await holderIsInspa(root, lock(), async () => "node.exe")).toBe(true);
    expect(await holderIsInspa(root, lock(undefined, "2026-01-01T00:00:00Z"), async () => "node.exe")).toBe(false);
  });
});

it("a lock whose number belongs to another program by now is taken over; a real one is not", async () => {
  mkdirSync(path.dirname(lockFile(root)), { recursive: true });
  const url = await serve(root);
  writeFileSync(lockFile(root), JSON.stringify(lock(url)));
  await expect(acquireProjectLock(root, { isInspa: holderIsInspa })).rejects.toBeInstanceOf(ProjectLockedError);
  expect(await openElsewhere(root)).toEqual({ pid: process.ppid, url });
  writeFileSync(lockFile(root), JSON.stringify(lock(NOBODY)));
  expect(await openElsewhere(root)).toBeNull();
  const mine = await acquireProjectLock(root, { isInspa: holderIsInspa });
  expect(mine.info.pid).toBe(process.pid);
  mine.release();
});
