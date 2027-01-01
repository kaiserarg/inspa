/**
 * A registry that is a file of answers, for the browser tests: `INSPA_REGISTRY_STAND_IN` names a JSON object of
 * address → what is there. Only with the fake agent, which only tests use; no address in it is ever asked over the
 * network, and an address that isn't in it answers 404. One that is `{ "authorization": …, "answer": … }` answers 401
 * without that header.
 */
import { readFileSync } from "node:fs";
import type { RegistryGet } from "./registry.js";

export function standInRegistry(env: NodeJS.ProcessEnv = process.env): RegistryGet | undefined {
  const file = env.INSPA_REGISTRY_STAND_IN;
  if (!file || env.INSPA_AGENT !== "fake") return undefined;
  return async (url, _max, _signal, headers) => {
    const answers = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const at = answers[url.href] as { authorization?: string; answer?: unknown } | undefined;
    if (at?.authorization)
      return headers?.Authorization === at.authorization
        ? { status: 200, type: "application/json", body: JSON.stringify(at.answer) }
        : { status: 401, type: "application/json", body: "{}" };
    return Object.hasOwn(answers, url.href)
      ? { status: 200, type: "application/json", body: JSON.stringify(answers[url.href]) }
      : { status: 404, type: "application/json", body: "{}" };
  };
}
