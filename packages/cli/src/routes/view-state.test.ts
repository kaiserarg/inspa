import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readViewStateCommand, saveViewStateCommand } from "@inspa/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RouteContext } from "./types.js";
import { viewStateRoutes } from "./view-state.js";

let dir: string;
const servers: Server[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "inspa-view-"));
});
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A server for the project in `folder`, as one start of Inspa has it. */
async function start(folder: string, env: Record<string, string> = {}) {
  const root = join(dir, folder);
  mkdirSync(root, { recursive: true });
  const route = viewStateRoutes({ INSPA_CONFIG_DIR: join(dir, "config"), ...env })({ projectRoot: root } as RouteContext);
  const server = createServer((req, res) => void (route(req, res, req.url!) || res.writeHead(404).end()));
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/view-state`;
  const read = async () => readViewStateCommand.response.parse(await (await fetch(url)).json());
  const save = async (body: unknown) => {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as unknown };
  };
  return { read, save };
}

describe("the view, kept by the server", () => {
  it("is there at the next start, for this folder only, and the person's for every folder", async () => {
    const first = await start("a/shop");
    const { id, project, person, name } = await first.read();
    expect([name, project, person]).toEqual(["Shop", null, null]);
    const saved = saveViewStateCommand.response.parse((await first.save({ id, project: { k: "1", gone: "x" }, person: { w: "1" } })).json);
    expect(saved.project?.was).toBeNull();
    const again = saveViewStateCommand.response.parse((await first.save({ id, project: { gone: null } })).json);
    expect([again.project?.was, again.person]).toEqual([saved.project?.rev, undefined]);
    expect((await (await start("a/shop")).read()).project).toEqual({ rev: again.project?.rev, values: { k: "1" } });
    const other = await (await start("b/shop")).read();
    expect([other.project, other.person?.values]).toEqual([null, { w: "1" }]);
  });

  it("refuses another project's page, and a body that isn't one", async () => {
    const a = await start("a");
    const b = await start("b");
    expect((await b.save({ id: (await a.read()).id, project: { k: "1" } })).status).toBe(409);
    expect((await b.save({ id: (await b.read()).id, project: { k: 1 } })).status).toBe(400);
    expect((await b.read()).project).toBeNull();
  });

  it("keeps nothing when told not to", async () => {
    const off = await start("a", { INSPA_KEEP_VIEW: "0" });
    expect(await off.read()).toEqual({ id: "", name: "", project: null, person: null });
    expect((await off.save({ id: "", project: { k: "1" } })).status).toBe(409);
  });
});
