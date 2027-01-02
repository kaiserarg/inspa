/**
 * The Library screens' routes.
 *
 *   GET  /api/library                         → { parts, uses, preview, newScreens }
 *   GET  /api/library/repeats[?at=file:l:c]   → { repeats } (with `at`: that piece and the others like it)
 *   POST /api/library/component { sites, name, fields?, route? }  → { message, … }: makes it and swaps the uses
 *   POST /api/library/not-component { id }    → { ok }
 *   POST /api/library/note { id, text }       → { ok }
 *   GET  /api/library/code?id=file#Name       → { code }: the file it is written in
 *   GET  /api/library/libraries               → { libraries, newScreens }: each with what adding it does here
 *   GET  /api/library/package?q=…            → what a package name, install command or npm link finds, and its plan
 *   POST /api/library/add { id }              → { message }: a well-known library's id, or a package name
 *   POST /api/library/add-parts { names }     → { message }: more of shadcn/ui's parts
 *   GET  /api/library/plan-from?link=…&name=… → { plan, … }: what adding a part of somebody else's library takes (library-add-from.ts)
 *   POST /api/library/add-from { plan }       → { message }: adds exactly that
 *   GET  /api/library/registry-parts          → { libraries }: what libraries added by their link have and the project doesn't
 *   POST /api/library/place { plan, target, where } → { message, src }: adds a planned part and puts it on a page (library-place.ts)
 *   GET  /api/library/link?q=…                → { found }: a library by its address, name or command (library-link.ts)
 *                                               or { found: null, needsKey } when it only answers with a key
 *   POST /api/library/key { for, key, in, name } → { ok }: tries a key and keeps it (registry-keys.ts); no answer ever holds one
 *   POST /api/library/remove-key { id }       → { ok }
 *   POST /api/library/add-link { link }       → { message }: keeps that library, and copies the part it named
 *   POST /api/library/remove-link { name }    → { message }: forgets it; copied parts stay
 *   POST /api/library/part-for-run { name, in? } → { files, packages }: a part of the library new pages use, for the agent at work (library-run-part.ts)
 *   POST /api/library/new-screens { id|null } → { ok }
 *
 * Every write is one step in History, undone like any other. Writes answer 409 while another edit runs.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  ExtractComponentError,
  findRepeats,
  INSERT_WHERE,
  type InsertWhere,
  keepRegistry,
  LIBRARY_FILE,
  libraryById,
  libraryGroups,
  libraryParts,
  libraryStatuses,
  makeRepeat,
  readLibrarySettings,
  removeRegistry,
  repeatAt,
  resolveInsideRoot,
  styleUses,
  withNote,
  writeLibrarySettings,
} from "@inspa/core";
import type { EditApiOptions } from "./edit-api.js";
import { stepRecorder } from "./edit-routes/record-step.js";
import { parseRoute } from "./edit-routes/request.js";
import { readJsonBody, sendJson } from "./http.js";
import { addLibrary, addParts, addPlan, LibraryAddError } from "./library-add.js";
import { addFrom, type AddFromOptions, SeenPlans } from "./library-add-from.js";
import { type FoundRegistry, linkPlan, lookUpLink, type NeededKey, neededKey } from "./library-link.js";
import { addPartForRun, keptAddress, partsToTell } from "./library-run-part.js";
import { linkedParts, placeFrom } from "./library-place.js";
import { findPackage, PackageLookupError } from "./library-package.js";
import { createLibraryPreview } from "./library-preview.js";
import { getPublic, KeyWanted, RegistryError, tryAddress } from "./registry.js";
import { covers, createRegistryKeys, KeyRefused, readKey, shownAddress, withKeys } from "./registry-keys.js";
import { standInRegistry } from "./registry-stand-in.js";
import { readTokens } from "./routes/tokens.js";
import { failure } from "./scope-refusal.js";

const PREFIX = "/api/library";
/**
 * The newest looked-up libraries, by a random id: only what was shown can be added. Not one list per folder, for the
 * reason the plans aren't (library-add-from.ts).
 */
const links = new Map<string, FoundRegistry>();
const KEPT_LINKS = 10;
/** What asked for a key, by a random id: the browser says which of these its key is for, never an address. */
const needs = new Map<string, NeededKey>();

class Refused extends Error {}

/** A package added by name, for {@link addPlan}. */
const byName = (name: string) => ({ id: name, name, packages: [name], marker: name, docs: "" });
const websiteOfPackage = (name: string) => `https://www.npmjs.com/package/${name}`;

export function createLibraryApi(opts: EditApiOptions, from: AddFromOptions = {}) {
  const { root } = opts;
  const keys = from.keys ?? createRegistryKeys();
  const ask = from.get ?? standInRegistry() ?? getPublic;
  const get0 = withKeys(ask, keys.find);
  const plans = new SeenPlans(root, get0);
  const preview = createLibraryPreview({ root, devUrl: opts.devUrl ?? opts.shots?.url });

  const step = stepRecorder(opts);

  const post = async (req: IncomingMessage, res: ServerResponse, what: string): Promise<void> => {
    const raw = await readJsonBody(req, { maxBytes: 64 * 1024 });
    const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const text = (key: string): string => {
      const v = b[key];
      if (typeof v !== "string" || !v.trim()) throw new Refused(`${key} is required`);
      return v.trim();
    };
    const strings = (key: string): string[] => (Array.isArray(b[key]) ? (b[key] as unknown[]).filter((x): x is string => typeof x === "string") : []);
    const route = parseRoute(b.route);
    const settings = readLibrarySettings(root);
    if (what === "component") {
      const req = { sites: strings("sites"), name: text("name"), fields: strings("fields") };
      if (!req.sites.length) throw new Refused("Pick at least one place to replace.");
      return step(res, route, async () => {
        const r = await makeRepeat(root, req);
        const places = `${r.swapped} ${r.swapped === 1 ? "place" : "places"}`;
        return { kind: "component", message: `Made ${r.name} and used it in ${places}`, files: r.files, component: r.name, body: { ...r } };
      });
    }
    if (what === "not-component") {
      writeLibrarySettings(root, { ...settings, notComponents: [...new Set([...settings.notComponents, text("id")])] });
      return sendJson(res, 200, { ok: true });
    }
    if (what === "note") {
      const id = text("id");
      const note = typeof b.text === "string" ? b.text : "";
      const name = id.split("#").pop()!;
      return step(res, route, () => {
        writeLibrarySettings(root, withNote(settings, id, note));
        return { kind: "manual", message: `Changed when to use ${name}`, files: [LIBRARY_FILE] };
      });
    }
    if (what === "new-screens") {
      const added = typeof b.id === "string" && settings.added?.includes(b.id) ? { id: b.id, name: b.id } : undefined;
      const linked = typeof b.id === "string" ? settings.registries?.[b.id] : undefined;
      const lib = typeof b.id === "string" ? (libraryById(b.id) ?? added ?? (linked && { id: b.id, name: linked.title })) : undefined;
      if (b.id !== null && !lib) throw new Refused("Inspa doesn't know that library.");
      const { newScreens: _, ...rest } = settings;
      // What agents are told of its parts is kept now: a run asks nobody.
      if (lib && linked) {
        const told = await partsToTell(keptAddress(root, lib.id), get0);
        rest.registries = { ...rest.registries, [lib.id]: { ...linked, ...told } };
      }
      return step(res, route, () => {
        writeLibrarySettings(root, lib ? { ...rest, newScreens: lib.id } : rest);
        return { kind: "manual", message: `New pages now use ${lib?.name ?? "your own library"}`, files: [LIBRARY_FILE] };
      });
    }
    if (what === "add") {
      const id = text("id");
      const status = libraryStatuses(root).find((l) => l.id === id);
      if (status?.blocked) throw new Refused(status.blocked);
      if (status?.inUse) throw new Refused(`${status.name} is already in this project.`);
      if (settings.added?.includes(id)) throw new Refused(`${id} is already in this project.`);
      return step(res, route, async () => {
        const { name } = await addLibrary(root, id);
        return { kind: "manual", message: `Added ${name}`, files: ["package.json", LIBRARY_FILE] };
      });
    }
    if (what === "add-parts") {
      const known = libraryGroups(root, []).find((l) => l.id === "shadcn");
      const names = strings("names").filter((n) => known?.missing.some((m) => m.name === n));
      if (!names.length) throw new Refused("Those components are already in this project, or Inspa can't add them.");
      return step(res, route, async () => {
        const files = await addParts(root, names);
        return { kind: "manual", message: `Added ${names.map((n) => n.replace(/-/g, " ")).join(", ")} from shadcn/ui`, files };
      });
    }
    if (what === "add-from") {
      const id = text("plan");
      const seen = plans.find(id);
      if (!seen) throw new Refused("Inspa doesn't have that plan any more. Look at the component again, then add it.");
      return step(res, route, async () => {
        const files = await addFrom(root, seen, from.runner);
        plans.forget(id);
        return { kind: "manual", message: `Added ${seen.plan.title} from ${seen.site}`, files };
      });
    }
    if (what === "part-for-run") {
      const added = await addPartForRun(typeof b.in === "string" ? b.in : root, text("name"), { ...from, get: get0 });
      return sendJson(res, 200, added);
    }
    if (what === "place") {
      const id = text("plan");
      const where = text("where") as InsertWhere;
      const target = text("target");
      if (!INSERT_WHERE.includes(where)) throw new Refused("where must be before, after or inside");
      const seen = plans.find(id);
      if (!seen) throw new Refused("Inspa doesn't have that plan any more. Drag the component again.");
      return step(res, route, async () => {
        const { name, src, files } = await placeFrom(root, seen, { target, where }, from.runner);
        plans.forget(id);
        const message = `Added ${seen.plan.title} from ${seen.site} and put it on the page`;
        return { kind: "insert", message, files, component: name, src, body: { src } };
      });
    }
    if (what === "key") {
      const id = text("for");
      const old = keys.byId(id);
      const need = needs.get(id) ?? (old && { address: old.address, url: old.asked, use: old });
      if (!need) throw new Refused("Inspa doesn't know any more which library that key is for. Look the library up again.");
      const key = readKey(need.address, { key: text("key"), in: text("in"), name: text("name") }, need.use);
      try {
        await tryAddress(need.url, { get: withKeys(ask, (link) => (covers(key.address, link) ? key : undefined)) });
      } catch (e) {
        if (!(e instanceof KeyWanted)) throw e;
        throw new Refused(`${shownAddress(need.address)} didn't accept that key. Check the key, and how the library wants it sent.`);
      }
      await keys.save(key, need.url);
      needs.delete(id);
      return sendJson(res, 200, { ok: true });
    }
    if (what === "remove-key") {
      await keys.remove(text("id"));
      return sendJson(res, 200, { ok: true });
    }
    if (what === "add-link") {
      const id = text("link");
      const found = links.get(id);
      const gone = () => new Refused("Inspa doesn't have that library any more. Look it up again, then add it.");
      if (!found) throw gone();
      if (found.blocked) throw new Refused(found.blocked);
      const seen = found.part && plans.find(found.part.id);
      if (found.part && !seen) throw gone();
      const copies = !!seen && (seen.plan.files.length > 0 || !!seen.plan.styles);
      const was = found.name ? settings.registries?.[found.name] : undefined;
      const kept = !!was && (!found.key || !!was.key);
      if (!copies && (!found.name || kept)) throw new Refused(`${seen?.plan.title ?? found.title} is already in this project.`);
      return step(res, route, async () => {
        const files = copies ? await addFrom(root, seen, from.runner) : [];
        if (found.part) plans.forget(found.part.id);
        links.delete(id);
        if (found.name) {
          const { title, url, key, site, parts } = found;
          const entry = { title, ...(url ? { url } : {}), ...(key ? { key } : {}), ...(site ? { site } : {}), ...(parts === undefined ? {} : { parts }) };
          files.push(...keepRegistry(root, found.name, entry));
        }
        const what = copies ? `${seen.plan.title} from ${found.title}` : found.title;
        return { kind: "manual", message: `Added ${what}`, files: [...new Set(files)] };
      });
    }
    if (what === "remove-link") {
      const name = text("name");
      const entry = settings.registries?.[name];
      if (!entry) throw new Refused("That library isn't in this project.");
      return step(res, route, () => ({ kind: "manual", message: `Removed ${entry.title}`, files: removeRegistry(root, name) }));
    }
    sendJson(res, 404, { error: "not found" });
  };

  const get = async (req: IncomingMessage, res: ServerResponse, what: string): Promise<void> => {
    if (what === "") {
      const parts = libraryParts(root);
      return sendJson(res, 200, {
        parts: parts.map(({ example, props0, snippet, ...p }) => ({
          ...p,
          ...(snippet ? { snippet: { jsx: snippet.jsx, tag: snippet.tag } } : {}),
          words: example ? (example.words ?? null) : p.takesChildren && !p.with.length ? p.name : null,
          drawn: !!example || (!!props0 && !p.with.length),
        })),
        uses: styleUses(
          root,
          readTokens(root).tokens.map((t) => t.name),
        ),
        groups: libraryGroups(root, parts),
        preview: await preview.url(),
        newScreens: readLibrarySettings(root).newScreens ?? null,
      });
    }
    if (what === "repeats") {
      const at = new URL(req.url ?? "/", "http://x").searchParams.get("at");
      const one = at ? repeatAt(root, at) : undefined;
      return sendJson(res, 200, { repeats: at ? (one ? [one] : []) : findRepeats(root) });
    }
    if (what === "code") {
      const id = new URL(req.url ?? "/", "http://x").searchParams.get("id");
      const part = libraryParts(root).find((p) => p.id === id);
      if (!part) return sendJson(res, 404, { error: "That component isn't in the project any more." });
      if (part.from) return sendJson(res, 200, { code: part.snippet!.jsx });
      return sendJson(res, 200, { code: readFileSync(resolveInsideRoot(root, part.file), "utf8") });
    }
    if (what === "package") {
      const found = await findPackage(root, new URL(req.url ?? "/", "http://x").searchParams.get("q") ?? "");
      const lib = found.known ? libraryById(found.known) : undefined;
      return sendJson(res, 200, { ...found, plan: found.inUse || found.blocked ? [] : addPlan(root, lib ?? byName(found.name)) });
    }
    if (what === "plan-from") {
      const q = new URL(req.url ?? "/", "http://x").searchParams;
      const { id, plan } = await plans.look(q.get("link") ?? "", q.get("name") ?? undefined);
      return sendJson(res, 200, { ...plan, plan: id });
    }
    if (what === "registry-parts") return sendJson(res, 200, { libraries: await linkedParts(root, get0) });
    if (what === "link") {
      const q = new URL(req.url ?? "/", "http://x").searchParams.get("q") ?? "";
      let found: FoundRegistry | null;
      try {
        found = await lookUpLink(root, q, plans, keys, get0);
      } catch (e) {
        if (!(e instanceof KeyWanted)) throw e;
        const need = neededKey(root, e);
        const id = randomUUID();
        needs.set(id, need);
        for (const old of needs.keys()) if (needs.size > KEPT_LINKS) needs.delete(old);
        const mine = keys.view(e.url);
        const { in: where, name } = mine ?? need.use ?? { in: "header", name: "Authorization" };
        return sendJson(res, 200, { found: null, needsKey: { id, address: shownAddress(need.address), in: where, name, refused: !!mine } });
      }
      if (!found) return sendJson(res, 200, { found: null });
      const id = randomUUID();
      links.set(id, found);
      for (const old of links.keys()) if (links.size > KEPT_LINKS) links.delete(old);
      const plan = found.part?.plan;
      return sendJson(res, 200, {
        found: {
          id,
          title: found.title,
          link: found.link,
          ...(found.name ? { name: found.name } : {}),
          ...(found.parts === undefined ? {} : { parts: found.parts, more: !!found.more }),
          ...(plan ? { part: plan.title } : {}),
          ...(found.blocked ? { blocked: found.blocked } : {}),
          ...(found.mine ? { key: found.mine } : {}),
          kept: found.kept,
          canAdd: !found.blocked && ((!!found.name && !found.kept) || !!plan?.files.length || !!plan?.styles),
          plan: found.blocked ? [] : linkPlan(root, found),
        },
      });
    }
    if (what === "libraries") {
      const libraries = [
        ...libraryStatuses(root).map((l) => ({ ...l, plan: l.inUse || l.blocked ? [] : addPlan(root, libraryById(l.id)!) })),
        ...(readLibrarySettings(root).added ?? []).map((name) => ({ id: name, name, packages: [name], docs: websiteOfPackage(name), inUse: true, plan: [] })),
      ];
      const keyOf = (url?: string) => {
        const key = url && keys.view(url.replaceAll("{name}", "x").replaceAll("{style}", "x"));
        return key ? { key } : {};
      };
      const linked = Object.entries(readLibrarySettings(root).registries ?? {}).map(([name, r]) => ({
        name,
        title: r.title,
        ...(r.site ? { link: r.site } : r.url ? { link: new URL(r.url.replaceAll("{name}", "x").replaceAll("{style}", "x")).origin } : {}),
        ...(r.parts === undefined ? {} : { parts: r.parts }),
        ...keyOf(r.url),
      }));
      return sendJson(res, 200, { libraries, linked, newScreens: readLibrarySettings(root).newScreens ?? null });
    }
    sendJson(res, 404, { error: "not found" });
  };

  return (req: IncomingMessage, res: ServerResponse, path: string): boolean => {
    if (path !== PREFIX && !path.startsWith(`${PREFIX}/`)) return false;
    const what = path.slice(PREFIX.length + 1);
    const work = req.method === "GET" ? get(req, res, what) : req.method === "POST" ? post(req, res, what) : undefined;
    if (!work) {
      res.writeHead(405, { allow: "GET, POST", "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Use GET or POST" }));
      return true;
    }
    work.catch((e: unknown) => {
      if (res.headersSent) return;
      if (
        e instanceof Refused ||
        e instanceof PackageLookupError ||
        e instanceof LibraryAddError ||
        e instanceof RegistryError ||
        e instanceof KeyRefused ||
        e instanceof ExtractComponentError
      )
        return sendJson(res, 422, { error: e.message });
      sendJson(res, ...failure(e, { error: (e as Error).message }));
    });
    return true;
  };
}
