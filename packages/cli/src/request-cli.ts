/**
 * `inspa run "<request>"`: a request without the editor. It goes the way a chat message with nothing selected goes
 * (`POST /api/edit`, target `open`): the same plan, limits, checks and review, and one step in History. When Inspa is
 * open on this project, that one does the work; otherwise Inspa starts here with no window, and stops again after it.
 *
 * `inspa engine` shows how an agent works on this project (`@inspa/core`, engine.ts), swaps the engine and makes new ones.
 */
import { createInterface } from "node:readline/promises";
import { chooseEngine, createEngine, describeEngine, ENGINE_DIR, EngineError, listEngines, newEngine, readEngine } from "@inspa/core";
import type { DesignsList, EditStreamItem } from "@inspa/protocol";
import { TOKEN_HEADER } from "./guard.js";
import { readServerInfo } from "./selection-api.js";
import type { CliIO } from "./index.js";
import type { DeskItem } from "./runs-desk.js";

/** What the edit's stream carries: its events, and what it asks on the way. */
type StreamItem = EditStreamItem | DeskItem;

export const RUN_HELP = `Usage: inspa run "<request>" [--page <route>] [--app <name|path>] [--url <url>] [--json]

Makes a change the way a message in Inspa's chat does, without opening the editor: your agent plans
it, makes it, and Inspa checks the result. It goes into a design, so your own files stay as they are
until you put it in your app. When Inspa is open on this project, the change shows up in the design
you have open; otherwise Inspa starts your app, makes a new design, and stops the app after.

  --page <route>    The page you mean, like /settings
  --app <name|path> In a monorepo, the app to change
  --url <url>       Use the dev server at this address
  --json            Print the result as JSON

If your agent asks something, you can answer in the terminal. In a script it is told to choose.
Exits 0 when it is done, 1 when it failed, and 2 when the change waits for your yes in Inspa.
`;

export const ENGINE_HELP = `Usage: inspa engine [--json]
       inspa engine list [--json]
       inspa engine use <id>
       inspa engine new "<name>"
       inspa engine init

The engine is how your agent works on this project: when it looks at its work again, what a page must
get right, your design rules, skills and memory. Without a command, shows the one in use.

  list   The engines you can use: the ones that come with Inspa, and this project's own
  use    Work with another one from the next request on. It's your choice only, and isn't committed
  new    Make your own from the one in use, in inspa/engines/, and use it
  init   Write ${ENGINE_DIR}/, the engine everybody on this project gets unless they choose another.
         Files that are already there stay as they are
`;

/** What an agent is told when it asks and nobody is at the terminal. */
export const NOBODY_HERE = "Nobody is here to answer. Choose what fits the request best, and say what you chose.";

export interface RunArgs {
  request: string;
  page?: string;
  app?: string;
  url?: string;
  json: boolean;
}

/** The arguments of `inspa run`, or what is wrong with them. */
export function parseRunArgs(argv: readonly string[]): RunArgs | string {
  const out: RunArgs = { request: "", json: false };
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const named = /^--(page|app|url)(?:=([\s\S]*))?$/.exec(arg);
    if (named) {
      const value = named[2] ?? argv[++i];
      if (!value || (named[2] === undefined && value.startsWith("--"))) return `--${named[1]} needs a value.`;
      out[named[1] as "page" | "app" | "url"] = value;
    } else if (arg === "--json") out.json = true;
    else if (arg.startsWith("--")) return `There is no option ${arg}.`;
    else words.push(arg);
  }
  out.request = words.join(" ").trim();
  if (!out.request) return 'Say what to change, like inspa run "Add a settings page".';
  if (out.page && !out.page.startsWith("/")) out.page = `/${out.page}`;
  return out;
}

export interface RunDeps {
  /** Starts Inspa on `cwd` with no window. */
  start(args: RunArgs): Promise<{ root: string; stop(): Promise<void> }>;
  /** The project's folder when Inspa may be open on it already. */
  root: string;
  /** Asks in the terminal; undefined when nobody is at one. */
  ask?: ((question: string) => Promise<string>) | undefined;
  fetch?: typeof fetch;
}

/** Ask in the terminal. */
export async function askInTerminal(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

/** Each line of a stream as JSON; a line that isn't is left out. */
async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamItem> {
  const decoder = new TextDecoder();
  let rest = "";
  const parse = (l: string): StreamItem[] => {
    try {
      return l.trim() ? [JSON.parse(l) as StreamItem] : [];
    } catch {
      return [];
    }
  };
  for await (const chunk of body) {
    const all = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = all.pop()!;
    for (const l of all) yield* parse(l);
  }
  yield* parse(rest);
}

/** Whether an Inspa that answers is behind `.inspa/server.json`: a crash leaves the file behind. */
async function answers(url: string, get: typeof fetch): Promise<boolean> {
  return get(new URL("/api/config", url), { signal: AbortSignal.timeout(3000) }).then(
    (r) => r.ok,
    () => false,
  );
}

/** The design the change went to; undefined when it went straight into the app's files. */
async function openDesign(url: string, headers: Record<string, string>, get: typeof fetch): Promise<{ slug: string; name: string } | undefined> {
  try {
    const list = (await (await get(new URL("/api/designs", url), { headers })).json()) as DesignsList;
    const at = list.designs.find((d) => d.slug === list.open);
    return at && { slug: at.slug, name: at.name };
  } catch {
    return undefined;
  }
}

export async function runRequest(argv: readonly string[], io: CliIO, deps: RunDeps): Promise<number> {
  if (argv.includes("-h") || argv.includes("--help")) {
    io.out(RUN_HELP);
    return 0;
  }
  const args = parseRunArgs(argv);
  if (typeof args === "string") {
    io.err(`inspa run: ${args}\n\n${RUN_HELP}`);
    return 1;
  }
  const get = deps.fetch ?? fetch;
  let root = deps.root;
  let server = args.app || args.url ? null : readServerInfo(root);
  if (server && !(await answers(server.url, get))) server = null;
  let own: Awaited<ReturnType<RunDeps["start"]>> | undefined;
  if (!server) {
    own = await deps.start(args);
    root = own.root;
    server = readServerInfo(root);
  }
  try {
    if (!server) {
      io.err("inspa run: Inspa started, but its address couldn't be read.\n");
      return 1;
    }
    const { url, token } = server;
    const headers = { "content-type": "application/json", ...(token ? { [TOKEN_HEADER]: token } : {}) };
    const res = await get(new URL("/api/edit", url), {
      method: "POST",
      headers: { ...headers, accept: "application/x-ndjson" },
      body: JSON.stringify({
        prompt: args.request,
        target: { kind: "open", ...(args.page ? { focus: args.page } : {}) },
        ...(args.page ? { route: args.page } : {}),
      }),
    });
    if (!res.ok || !res.body) {
      const said = (await res.json().catch(() => ({}))) as { error?: string };
      io.err(`inspa run: ${said.error ?? `Inspa answered ${res.status}.`}\n`);
      return 1;
    }
    let last: Extract<EditStreamItem, { type: "done" | "error" }> | undefined;
    let status = "";
    for await (const e of lines(res.body)) {
      if (e.type === "agent-output" && e.event.type === "status" && e.event.message && e.event.message !== status) {
        status = e.event.message;
        if (!args.json) io.err(`${status}\n`);
      } else if (e.type === "question") {
        const choices = e.quickAnswers?.length ? ` (${e.quickAnswers.join(" / ")})` : "";
        const answer = (await deps.ask?.(`${e.text}${choices} `)) || NOBODY_HERE;
        await get(new URL("/api/runs/answer", url), {
          method: "POST",
          headers,
          body: JSON.stringify({ runId: e.runId, questionId: e.questionId, answer: answer.slice(0, 2000) }),
        });
      } else if (e.type === "done" || e.type === "error") last = e;
    }
    if (!last) {
      io.err("inspa run: Inspa stopped before the change was finished.\n");
      return 1;
    }
    const held = last.type === "done" && last.needsApproval;
    // The change is in a design, not in the files of the person's own folder: say which.
    const design = last.type === "done" && last.files.length && !held ? await openDesign(url, headers, get) : undefined;
    if (args.json) {
      const { type, ...result } = last;
      io.out(`${JSON.stringify({ ok: type === "done", ...result, ...(design ? { design } : {}) }, null, 2)}\n`);
    } else if (last.type === "error") io.err(`inspa run: ${last.message}\n`);
    else {
      io.out(`${last.summary}\n${last.files.length ? `\n${last.files.map((f) => `  ${f}`).join("\n")}\n` : ""}`);
      if (design) io.out(`\nIt's in the design "${design.name}". Open this project in Inspa to see it, change it or put it in your app.\n`);
      if (held) io.out("\nNothing changed yet. This one needs your yes: open the project in Inspa to see it.\n");
    }
    return last.type === "error" ? 1 : held ? 2 : 0;
  } finally {
    await own?.stop();
  }
}

export async function runEngine(argv: readonly string[], io: CliIO, cwd: string): Promise<number> {
  if (argv.includes("-h") || argv.includes("--help")) {
    io.out(ENGINE_HELP);
    return 0;
  }
  const json = argv.includes("--json");
  const [what, ...rest] = argv.filter((a) => a !== "--json");
  const name = rest.join(" ").trim();
  const wrote = (files: string[]) => files.map((f) => `  ${f}`).join("\n");
  const named = what === "use" || what === "new";
  if (what === undefined || what === "list" || what === "init" || (named && name)) {
    if (!named && name) io.err(`inspa engine: unexpected "${name}"\n\n${ENGINE_HELP}`);
    else
      try {
        if (what === "init") {
          const made = createEngine(cwd);
          io.out(made.length ? `Wrote:\n${wrote(made)}\n` : `${ENGINE_DIR}/ is already set up.\n`);
        } else if (what === "new") {
          const made = await newEngine(cwd, name);
          io.out(`Made ${made.id}, and it's in use now:\n${wrote(made.files)}\n`);
        } else if (what === "use") {
          await chooseEngine(cwd, name);
          io.out(`${readEngine(cwd).name} is in use from the next request on.\n`);
        } else if (what === "list") {
          const { id: use } = readEngine(cwd);
          const engines = listEngines(cwd);
          io.out(
            json ? `${JSON.stringify({ use, engines }, null, 2)}\n` : engines.map((e) => `${e.id === use ? "*" : " "} ${e.id.padEnd(12)} ${e.line}\n`).join(""),
          );
        } else {
          const engine = readEngine(cwd);
          io.out(json ? `${JSON.stringify(engine, null, 2)}\n` : `${describeEngine(cwd, engine).join("\n")}\n`);
        }
        return 0;
      } catch (e) {
        if (!(e instanceof EngineError)) throw e;
        io.err(`inspa engine: ${e.message}\n`);
      }
    return 1;
  }
  io.err(
    `inspa engine: ${named ? `say which one, like inspa engine ${what} ${what === "use" ? "careful" : '"Our way"'}` : `there is no "${what}"`}\n\n${ENGINE_HELP}`,
  );
  return 1;
}
