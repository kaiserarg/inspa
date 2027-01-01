/** `POST /api/prototype-pages` on the real server, on a copy of examples/ledgerly: tag, list, take off, refuse. */
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { FakeAgent } from "@inspa/core";
import { createSessionState, startInspaServer, type InspaServer } from "./index.js";
import { useLedgerlyRepo } from "../test/fixtures/ledgerly-repo.js";

const ledgerly = useLedgerlyRepo("inspa-prototype-pages-");
let dir: string;
let server: InspaServer;

beforeEach(async () => {
  dir = ledgerly();
  const session = createSessionState(dir);
  server = await startInspaServer({
    uiDir: fileURLToPath(new URL("../test/fixtures/fake-ui/", import.meta.url)),
    appUrl: "http://localhost:5999/",
    port: 0,
    edit: { root: dir, agent: new FakeAgent(), session },
    api: async (req, res) => session.handle(req, res),
  });
});
afterEach(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = async (path: string, body?: unknown) => {
  const res = await fetch(new URL(path, server.url), {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", origin: new URL(server.url).origin },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: (await res.json()) as { pages?: string[]; error?: string } };
};

it("tags pages, lists them with the prototypes, and takes the tag off", async () => {
  expect(await call("/api/prototype-pages", { routes: ["/customers", "/settings"], on: true })).toMatchObject({
    status: 200,
    body: { pages: ["/customers", "/settings"] },
  });
  expect((await call("/api/prototypes")).body.pages).toEqual(["/customers", "/settings"]);
  expect((await call("/api/prototype-pages", { routes: ["/settings"], on: false })).body.pages).toEqual(["/customers"]);
});

it("tags all of them or none, and says why", async () => {
  const got = await call("/api/prototype-pages", { routes: ["/customers", "/nowhere"], on: true });
  expect(got.status).toBe(422);
  expect(got.body.error).toContain("can't be a prototype");
  expect((await call("/api/prototypes")).body.pages).toEqual([]);
});

it("refuses a request without pages", async () => {
  expect((await call("/api/prototype-pages", { routes: [], on: true })).status).toBe(400);
});
