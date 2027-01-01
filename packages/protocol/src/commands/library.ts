/**
 * Commands: the Library screens (cli `library-api.ts` over core `library.ts` and `edit/repeats.ts`). Every write is one
 * step in History. Refusals are {@link ErrorReplySchema}: 409 `busy`, 422 when it can't be done, in plain words.
 */

import { z } from "zod";
import { defineCommand, NoRequestSchema } from "./command.js";
import { PageRouteSchema } from "./shapes.js";

const route = PageRouteSchema.optional();
const Id = z.string().trim().min(1);
const Written = z.object({ ok: z.literal(true), message: z.string(), files: z.array(z.string()) });
const Ok = z.object({ ok: z.literal(true) });
/** The library new screens are made with; null: the project's own. */
const newScreens = z.string().nullable();
/** How a library's key is sent: a header, or a part of the address. */
const keyIn = z.enum(["header", "param"]);
/** The person's own key for a library: where it goes, never the key. */
const LibraryKey = z.object({ id: z.string(), address: z.string(), in: keyIn, name: z.string() });

export const libraryCommand = defineCommand({
  name: "components.library",
  group: "components",
  method: "GET",
  path: "/api/library",
  summary: "The project's own components with their kinds and uses, where each style is used, and the address that draws them.",
  request: NoRequestSchema,
  response: z.object({
    parts: z.array(z.looseObject({ id: z.string(), name: z.string(), file: z.string(), uses: z.number(), words: z.string().nullable(), drawn: z.boolean() })),
    uses: z.record(z.string(), z.object({ n: z.number(), files: z.array(z.object({ file: z.string(), n: z.number() })) })),
    preview: z.string().nullable(),
    /** The libraries in use, each with the parts it has that the project hasn't yet. */
    groups: z.array(z.object({ id: z.string(), name: z.string(), docs: z.string(), missing: z.array(z.object({ name: z.string(), line: z.string() })) })),
    newScreens,
  }),
});

export const libraryRepeatsCommand = defineCommand({
  name: "components.library-repeats",
  group: "components",
  method: "GET",
  path: "/api/library/repeats",
  summary: "What is built by hand more than once. With `at` (file:line:column): that piece and the others like it.",
  request: z.object({ at: z.string().optional() }),
  response: z.object({
    repeats: z.array(
      z.looseObject({
        id: z.string(),
        name: z.string(),
        tag: z.string(),
        sites: z.array(z.looseObject({ src: z.string() })),
        fields: z.array(z.looseObject({})),
      }),
    ),
  }),
});

export const libraryCodeCommand = defineCommand({
  name: "components.library-code",
  group: "components",
  method: "GET",
  path: "/api/library/code",
  summary: "The file a component (`file#Name`) is written in.",
  request: z.object({ id: Id }),
  response: z.object({ code: z.string() }),
});

export const librariesCommand = defineCommand({
  name: "components.library-libraries",
  group: "components",
  method: "GET",
  path: "/api/library/libraries",
  summary: "The well-known libraries that can be added, each with what adding it does here or why it can't be.",
  request: NoRequestSchema,
  response: z.object({
    libraries: z.array(z.looseObject({ id: z.string(), name: z.string(), inUse: z.boolean(), blocked: z.string().optional(), plan: z.array(z.string()) })),
    /** Libraries added by their link, by their short name. */
    linked: z.array(z.object({ name: z.string(), title: z.string(), link: z.string().optional(), parts: z.number().optional(), key: LibraryKey.optional() })),
    newScreens,
  }),
});

export const libraryPackageCommand = defineCommand({
  name: "components.library-package",
  group: "components",
  method: "GET",
  path: "/api/library/package",
  summary: "What a package name, install command or npm link finds in the registry, and whether it can be added here.",
  request: z.object({ q: Id }),
  response: z.object({
    name: z.string(),
    known: z.string().optional(),
    version: z.string(),
    description: z.string(),
    license: z.string(),
    needs: z.array(z.string()),
    inUse: z.boolean(),
    blocked: z.string().optional(),
    plan: z.array(z.string()),
  }),
});

export const libraryLinkCommand = defineCommand({
  name: "components.library-link",
  group: "components",
  method: "GET",
  path: "/api/library/link",
  summary:
    "What a library's address, a site's address, a name from components.json or a `shadcn add` command leads to. A command is read, never run. Null for a package name.",
  request: z.object({ q: Id }),
  response: z.object({
    found: z
      .object({
        /** For `components.library-add-link`. */
        id: z.string(),
        title: z.string(),
        link: z.string(),
        name: z.string().optional(),
        parts: z.number().optional(),
        more: z.boolean().optional(),
        part: z.string().optional(),
        blocked: z.string().optional(),
        key: LibraryKey.optional(),
        kept: z.boolean(),
        canAdd: z.boolean(),
        plan: z.array(z.string()),
      })
      .nullable(),
    /** It only answers with a key: give one with `components.library-key`, then look again. `refused`: it had one. */
    needsKey: LibraryKey.extend({ refused: z.boolean() }).optional(),
  }),
});

export const libraryKeyCommand = defineCommand({
  name: "components.library-key",
  group: "components",
  method: "POST",
  path: "/api/library/key",
  summary: "Try a person's key for a library and keep it in their own Inspa settings. It goes only to that library's address and is never in an answer.",
  /** `for`: the id of `needsKey`, or of the key it replaces. */
  request: z.object({ for: Id, key: Id, in: keyIn, name: Id }),
  response: Ok,
});

export const removeLibraryKeyCommand = defineCommand({
  name: "components.library-remove-key",
  group: "components",
  method: "POST",
  path: "/api/library/remove-key",
  summary: "Forget a person's key for a library.",
  request: z.object({ id: Id }),
  response: Ok,
});

export const addLinkCommand = defineCommand({
  name: "components.library-add-link",
  group: "components",
  method: "POST",
  path: "/api/library/add-link",
  summary: "Add exactly what `components.library-link` showed: keep the library and copy the component it named, if any.",
  request: z.object({ link: Id, route }),
  response: Written,
});

export const removeLinkCommand = defineCommand({
  name: "components.library-remove-link",
  group: "components",
  method: "POST",
  path: "/api/library/remove-link",
  summary: "Take a library added by its link out of the project's settings. Copied components stay.",
  request: z.object({ name: Id, route }),
  response: Written,
});

export const makeRepeatCommand = defineCommand({
  name: "components.library-make",
  group: "components",
  method: "POST",
  path: "/api/library/component",
  summary: "Make one component from the pieces at `sites` and use it in each of them.",
  request: z.object({ sites: z.array(z.string()).min(1), name: Id, fields: z.array(z.string()).optional(), route }),
  response: Written.extend({ name: z.string(), componentFile: z.string(), props: z.array(z.string()), swapped: z.number() }),
});

export const notComponentCommand = defineCommand({
  name: "components.library-not-component",
  group: "components",
  method: "POST",
  path: "/api/library/not-component",
  summary: "Stop suggesting a repeat as a component.",
  request: z.object({ id: Id }),
  response: Ok,
});

export const libraryNoteCommand = defineCommand({
  name: "components.library-note",
  group: "components",
  method: "POST",
  path: "/api/library/note",
  summary: "Write when to use a component; the agent follows it too. Empty takes it out.",
  request: z.object({ id: Id, text: z.string(), route }),
  response: Written,
});

export const addLibraryCommand = defineCommand({
  name: "components.library-add",
  group: "components",
  method: "POST",
  path: "/api/library/add",
  summary: "Install a library, a well-known one by its id or any React library by its package name, and use it for new screens.",
  request: z.object({ id: Id, route }),
  response: Written,
});

export const addPartsCommand = defineCommand({
  name: "components.library-add-parts",
  group: "components",
  method: "POST",
  path: "/api/library/add-parts",
  summary: "Copy more of shadcn/ui's components into the project, by their names there (`accordion`).",
  request: z.object({ names: z.array(z.string()).min(1), route }),
  response: Written,
});

export const planFromCommand = defineCommand({
  name: "components.library-plan-from",
  group: "components",
  method: "GET",
  path: "/api/library/plan-from",
  summary: "What adding one part of a library in shadcn's registry format takes: files, packages and styles. Writes nothing.",
  /** `link`: the library's list, one of its parts, or its address with `{name}`. Without `name` it has to be a part's. */
  request: z.object({ link: Id, name: Id.optional() }),
  response: z.object({
    /** For `components.library-add-from`. */
    plan: z.string(),
    name: z.string(),
    title: z.string(),
    parts: z.array(z.string()),
    reused: z.array(z.string()),
    files: z.array(z.object({ path: z.string(), content: z.string(), part: z.string() })),
    origins: z.record(z.string(), z.string()),
    packages: z.array(z.string()),
    devPackages: z.array(z.string()),
    styles: z.object({ file: z.string(), css: z.string() }).nullable(),
    kept: z.array(z.string()),
  }),
});

export const addFromCommand = defineCommand({
  name: "components.library-add-from",
  group: "components",
  method: "POST",
  path: "/api/library/add-from",
  summary: "Add exactly what a plan of `components.library-plan-from` showed. Never writes over a file.",
  request: z.object({ plan: Id, route }),
  response: Written,
});

export const partForRunCommand = defineCommand({
  name: "components.library-part-for-run",
  group: "components",
  method: "POST",
  path: "/api/library/part-for-run",
  summary: "Copy a part of the library new screens are made with, for the agent at work in the chat: its files join the agent's change.",
  /** `in`: the copy of the project the agent works in. */
  request: z.object({ name: Id, in: z.string().optional() }),
  response: z.object({ files: z.array(z.string()), packages: z.array(z.string()) }),
});

export const registryPartsCommand = defineCommand({
  name: "components.library-registry-parts",
  group: "components",
  method: "GET",
  path: "/api/library/registry-parts",
  summary: "What the libraries added by their link list and the project doesn't have yet. Reads their lists over the network.",
  request: NoRequestSchema,
  response: z.object({
    libraries: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        /** For `components.library-plan-from`. */
        link: z.string(),
        parts: z.array(z.object({ name: z.string(), title: z.string(), description: z.string() })),
        error: z.string().optional(),
      }),
    ),
  }),
});

export const placePartCommand = defineCommand({
  name: "components.library-place",
  group: "components",
  method: "POST",
  path: "/api/library/place",
  summary:
    "Add exactly what a plan of `components.library-plan-from` showed and put its component before, after or inside an element, as one step. Nothing changes when either can't be done.",
  request: z.object({ plan: Id, target: Id, where: z.enum(["before", "after", "inside"]), route }),
  /** `src`: where the new element starts. */
  response: Written.extend({ src: z.string() }),
});

export const newScreensCommand = defineCommand({
  name: "components.library-new-screens",
  group: "components",
  method: "POST",
  path: "/api/library/new-screens",
  summary: "Pick the library new screens are made with; null for the project's own.",
  request: z.object({ id: newScreens, route }),
  response: Written,
});

/** The library commands, for `COMMANDS`. */
export const libraryCommands = [
  libraryCommand,
  libraryRepeatsCommand,
  libraryCodeCommand,
  librariesCommand,
  libraryPackageCommand,
  makeRepeatCommand,
  notComponentCommand,
  libraryNoteCommand,
  addLibraryCommand,
  addPartsCommand,
  planFromCommand,
  addFromCommand,
  registryPartsCommand,
  placePartCommand,
  libraryLinkCommand,
  libraryKeyCommand,
  removeLibraryKeyCommand,
  addLinkCommand,
  removeLinkCommand,
  partForRunCommand,
  newScreensCommand,
];
