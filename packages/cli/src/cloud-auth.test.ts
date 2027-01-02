import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SharedLinkDetail } from "@inspa/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type CloudDeps, credentialsPath, readCredentials, runLogin, runLogout, runWhoami, writeCredentials } from "./cloud-auth.js";
import { changeSignIn, signInState } from "./cloud-sign-in.js";
import { createContextCloud } from "./context-cloud.js";
import { createContextStore } from "./context-store.js";
import { designLink, keepMade } from "./design-link.js";
import { onLink, readLinks } from "./share.js";

const NEW = "https://cloud.inspa.app";
/** The default before, which sign-ins and links from then still hold. */
const OLD = "https://inspa-cloud.grumpygame.workers.dev";
const ID = "abcdefgh234567abcdef";

let dir: string;
let root: string;
let env: Record<string, string>;
let asked: string[];
let said: string;
let deps: CloudDeps;
const io = { out: (t: string) => void (said += t), err: (t: string) => void (said += t) };

/** One Inspa Cloud at every address, as the real one is. Nothing leaves this process. */
const answer = (at: string, token: string | null): [number, unknown?] => {
  if (at === "POST /api/cli/login/start")
    return [201, { code: "c", url: "https://allow.invalid", expiresAt: new Date(Date.now() + 60_000).toISOString(), interval: 1 }];
  if (at === "POST /api/cli/login/poll")
    return [200, { status: "approved", secret: "t-new", token: { id: "2", name: "new" }, user: { id: "1", name: "Bo", email: null } }];
  if (!token) return [401];
  if (at === "GET /api/me") return [200, { user: { id: "1", name: "Bo", email: null }, workspaces: [] }];
  if (at === "DELETE /api/tokens/current") return [204];
  if (at === "GET /api/shares") return [200, { shares: [link] }];
  if (at === `GET /api/shares/${ID}`) return [200, link];
  if (at === "GET /api/context") return [200, { items: [], used: 0, limits: { file: 1, project: 1 } }];
  return [404];
};
const link = {
  id: ID,
  url: `${OLD}/p/${ID}`,
  title: "Shop",
  password: false,
  off: false,
  expiresAt: null,
  version: 1,
  updatedAt: 1,
  versions: [{ number: 1, note: null }],
} as unknown as SharedLinkDetail;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "inspa-cloud-auth-"));
  root = join(dir, "shop");
  env = { INSPA_CONFIG_DIR: join(dir, "config") };
  asked = [];
  said = "";
  deps = {
    env,
    hostname: () => "desk",
    fetch: async (input, init) => {
      const url = new URL(String(input));
      const token = new Headers(init?.headers).get("authorization");
      asked.push(`${init?.method ?? "GET"} ${url.origin}${url.pathname}${token ? ` ${token.replace("Bearer ", "")}` : ""}`);
      const [status, body] = answer(`${init?.method ?? "GET"} ${url.pathname}`, token);
      return new Response(body === undefined ? null : JSON.stringify(body), { status });
    },
  };
});
afterEach(async () => {
  await changeSignIn(deps, "cancel");
  rmSync(dir, { recursive: true, force: true });
});

const file = () => credentialsPath(env);
const signedInAt = (cloud: string) =>
  writeCredentials(file(), { cloud, token: "t-kept", tokenId: "1", tokenName: "kept", user: { id: "1", name: "Bo", email: null }, createdAt: "2026-01-01" });

it.each([
  ["the default", [], undefined, NEW],
  ["INSPA_CLOUD_URL", [], "https://env.invalid/", "https://env.invalid"],
  ["--cloud, also over INSPA_CLOUD_URL", ["--cloud", "https://flag.invalid"], "https://env.invalid", "https://flag.invalid"],
  ["the address from before, when asked for", ["--cloud", OLD], undefined, OLD],
])("inspa login goes to %s", async (_, args, fromEnv, cloud) => {
  if (fromEnv) env.INSPA_CLOUD_URL = fromEnv;
  expect(await runLogin(["--no-open", ...args], io, deps)).toBe(0);
  expect(asked).toEqual([`POST ${cloud}/api/cli/login/start`, `POST ${cloud}/api/cli/login/poll`]);
  expect(said).toContain(`Signed in to ${cloud} as Bo.`);
  expect(readCredentials(file())).toMatchObject({ cloud, token: "t-new" });
});

it.each([undefined, "https://cloud.invalid"])("the app's sign-in goes to the default, or to INSPA_CLOUD_URL (%s)", async (fromEnv) => {
  if (fromEnv) env.INSPA_CLOUD_URL = fromEnv;
  await changeSignIn(deps, "start");
  expect(asked).toEqual([`POST ${fromEnv ?? NEW}/api/cli/login/start`]);
});

it.each([OLD, NEW])("a sign-in kept at %s goes on working in the command line, Share and context", async (cloud) => {
  signedInAt(cloud);
  const before = readFileSync(file(), "utf8");
  expect(await runWhoami([], io, deps)).toBe(0);
  expect(said).toContain("as Bo");
  expect(await signInState(deps)).toEqual({ account: { name: "Bo", email: null }, waiting: null, problem: null });
  expect((await readLinks(deps, root)).map((l) => l.id)).toEqual([ID]);
  const context = await createContextCloud(root, createContextStore(root), deps).state();
  expect(context).toMatchObject({ account: { name: "Bo" }, problem: null });
  expect(asked.filter((a) => !a.includes(` ${cloud}/`) || !a.endsWith(" t-kept"))).toEqual([]);
  expect(readFileSync(file(), "utf8")).toBe(before);
});

it.each(["the command line", "the app"])("signing out in %s ends the sign-in where it was made", async (where) => {
  signedInAt(OLD);
  if (where === "the app") await changeSignIn(deps, "sign-out");
  else expect(await runLogout([], io, deps)).toBe(0);
  expect(asked).toEqual([`DELETE ${OLD}/api/tokens/current t-kept`]);
  expect(existsSync(file())).toBe(false);
});

it("signing in again moves to the new address and ends the old sign-in", async () => {
  signedInAt(OLD);
  expect(await runLogin(["--no-open"], io, deps)).toBe(0);
  expect(readCredentials(file())).toMatchObject({ cloud: NEW, token: "t-new" });
  expect(asked.at(-1)).toBe(`DELETE ${OLD}/api/tokens/current t-kept`);
});

it("a link shared at the old address is still the design's own after signing in at the new one", async () => {
  signedInAt(NEW);
  keepMade(env, link, root, "tree");
  expect(await onLink(deps, root, "GET", ID)).toMatchObject({ id: ID, url: link.url });
  expect(await designLink(deps, root)).toMatchObject({ id: ID, url: link.url, version: 1 });
});
