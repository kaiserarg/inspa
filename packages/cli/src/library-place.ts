/**
 * Parts of the libraries that were added by their link: what they have that the project doesn't, and putting one on a
 * page, which copies it in (library-add-from.ts) and writes it at its place as one write.
 */
import { readFileSync } from "node:fs";
import {
  insertJsxElement,
  InsertEditError,
  type InsertWhere,
  type LibraryPart,
  libraryParts,
  readLibrarySettings,
  resolveSource,
  resolveInsideRoot,
} from "@inspa/core";
import { addFrom, type More, type SeenPlan } from "./library-add-from.js";
import { LibraryAddError, type Runner, tailwindCss } from "./library-add.js";
import { hasParts, listRegistry, type RegistryGet, type RegistryListing, RegistryError } from "./registry.js";

/** The kinds of part that can stand on a page. */
const ON_A_PAGE = new Set(["", "ui", "component", "block"]);
/** A list is read again after this long. */
const KEPT_MS = 10 * 60_000;
const lists = new Map<string, { at: number; list: RegistryListing }>();

export interface LinkedParts {
  id: string;
  name: string;
  /** The library's address, for `components.library-plan-from`. */
  link: string;
  parts: { name: string; title: string; description: string }[];
  /** Why its list couldn't be read. */
  error?: string;
}

/** Each library added by its link, with the parts it lists that the project doesn't have. */
export async function linkedParts(root: string, get?: RegistryGet): Promise<LinkedParts[]> {
  const has = hasParts(root);
  const kept = Object.entries(readLibrarySettings(root).registries ?? {});
  return Promise.all(
    kept.flatMap(([id, { title, url }]) => {
      if (!url) return [];
      const read = async (): Promise<LinkedParts> => {
        const seen = lists.get(url);
        const of = { id, name: title, link: url };
        try {
          const list = seen && Date.now() - seen.at < KEPT_MS ? seen.list : await listRegistry(url, get ? { get } : {});
          if (list !== seen?.list) lists.set(url, { at: Date.now(), list });
          const parts = list.parts
            .filter((p) => !p.refused && ON_A_PAGE.has(p.kind) && !has(p.name))
            .map(({ name, title, description }) => ({ name, title, description }));
          return { ...of, parts };
        } catch (e) {
          if (!(e instanceof RegistryError)) throw e;
          return { ...of, parts: [], error: e.message };
        }
      };
      return [read()];
    }),
  );
}

const stem = (file: string) => file.replace(/^.*\//, "").replace(/\.\w+$/, "");

/** The component a file gives a page: the one the Library shows for it, else its first export that is one. */
function componentOf(root: string, file: string): { name: string; file: string; part?: LibraryPart } | null {
  const part = libraryParts(root).find((p) => p.file === file);
  if (part) return { name: part.name, file, part };
  const code = readFileSync(resolveInsideRoot(root, file), "utf8");
  const found = /export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class)\s+([A-Z]\w*)/.exec(code)?.[1] ?? /export\s*\{\s*([A-Z]\w*)/.exec(code)?.[1];
  return found ? { name: found, file } : null;
}

/** The file of the planned part itself, among those of the parts it builds on. */
function mainFile(root: string, { plan }: SeenPlan): string | undefined {
  const code = (f: string) => /\.[jt]sx$/.test(f);
  const own = plan.files.filter((f) => f.part === plan.name && code(f.path)).map((f) => f.path);
  const there = () => libraryParts(root).find((p) => stem(p.file) === plan.name)?.file;
  return own.find((f) => stem(f) === plan.name || stem(f) === "index") ?? own[0] ?? there();
}

export interface PlaceRequest {
  target: string;
  where: InsertWhere;
}

/** Copies the planned part in and puts it at `where` of `target`. Nothing changes when either can't be done. */
export async function placeFrom(
  root: string,
  seen: SeenPlan,
  { target, where }: PlaceRequest,
  runner?: Runner,
): Promise<{ name: string; src: string; files: string[] }> {
  const { title } = seen.plan;
  const no = (why: string) => new LibraryAddError(`Couldn't add ${title}. ${why} Nothing was changed.`);
  // Before anything is installed: a target that can't be found is no reason to wait.
  const at = resolveSource(root, target);
  const page = resolveInsideRoot(root, at.file);
  const was = readFileSync(page, "utf8");
  let done: { name: string; src: string } | undefined;
  const more: More = async (keep) => {
    // Installing takes a while, and the place was picked in the page as it was.
    if (readFileSync(page, "utf8") !== was) throw no("The page changed while it was being added. Try again.");
    const file = mainFile(root, seen);
    const found = file ? componentOf(root, file) : null;
    if (!found) throw no("It has no component Inspa can put on a page.");
    const { name, part } = found;
    keep(page);
    const css = tailwindCss(root);
    if (css) keep(resolveInsideRoot(root, css));
    const words = part?.example?.words ?? (part?.takesChildren && !part.with.length ? name : undefined);
    const put = (w: InsertWhere) =>
      insertJsxElement(root, {
        target,
        where: w,
        component: { name, file: found.file },
        ...(part?.snippet ? { part: part.id } : { props: part?.props0 ?? {} }),
        ...(words ? { children: words } : {}),
      });
    try {
      // What can't hold anything has it beside it.
      const written = await put(where).catch((e: unknown) => {
        if (where === "inside" && e instanceof InsertEditError && (e.reason === "void" || e.reason === "inside")) return put("after");
        throw e;
      });
      done = { name, src: written.src };
      return [written.file];
    } catch (e) {
      throw no(e instanceof Error ? e.message : String(e));
    }
  };
  const files = await addFrom(root, seen, runner, { more });
  return { ...done!, files: [...new Set(files)] };
}
