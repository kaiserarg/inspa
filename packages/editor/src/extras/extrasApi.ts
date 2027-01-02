/** What the page of libraries, skills and MCP servers asks of Inspa (packages/cli/src/skills-api.ts, mcp-servers-api.ts). */

export interface Skill {
  name: string;
  description: string;
  /** `team`: under `inspa/extensions`. */
  source: "project" | "team";
  /** Its folder in the project. */
  dir: string;
}

/** How an agent works on this project: when it looks again at its work, and what that must hold to. */
export interface Engine {
  id: string;
  name: string;
  line: string;
  /** A folder in the project. */
  own: boolean;
}

export interface Engines {
  use: string;
  engines: Engine[];
  /** What in the one in use can't be used. */
  problems: string[];
}

/** A skill that can be added. */
export interface FoundSkill {
  name: string;
  /** `owner/repo` on GitHub. */
  from: string;
  path?: string;
  ref?: string;
  /** How many times skills.sh counted it being added. */
  installs?: number;
}

export interface SkillLook {
  name: string;
  description: string;
  /** Its instructions. */
  text: string;
  /** How many files come with it. */
  files: number;
  path: string;
  /** Which version was shown: only that one is added. */
  rev: string;
}

export interface ServerTool {
  name: string;
  about: string;
  /** It says it only reads. */
  reads: boolean;
}

/** An MCP server of the chat. */
export interface McpServer {
  id: string;
  name: string;
  /** Its address, or the command that starts it. */
  runs: string;
  program: boolean;
  tools: ServerTool[];
  /** What the chat may do with it. */
  may: "read" | "all";
  state: "ready" | "sign-in" | "problem";
  problem?: string;
  /** The page to sign in on, while Inspa waits for it. */
  url?: string;
  signedIn?: boolean;
}

export interface ServerField {
  key: string;
  label: string;
  hint?: string;
  needed: boolean;
  secret: boolean;
  /** What is sent, with `{}` where the person's words go. */
  as?: string;
  value?: string;
}

export type ServerAt = { url: string; sse?: boolean; headers?: Record<string, string> } | { command: string; args?: string[]; env?: Record<string, string> };

/** One that can be added. */
export interface FoundServer {
  name: string;
  about: string;
  at: ServerAt;
  runs: string;
  fields: ServerField[];
  from?: string;
  /** Who put it in the registry. */
  by?: string;
  /** Run by the company it is named after. */
  official?: true;
  /** What it takes to use it. */
  needs?: string;
  link?: string;
  /** Named by Inspa, so the person may want another name. */
  pasted?: true;
}

export type ServerAction = "check" | "sign-in" | { may: "read" | "all" };

export interface ExtrasApi {
  engines(): Promise<Engines>;
  useEngine(id: string): Promise<Engines>;
  /** A new one from the one in use, used from now on. */
  newEngine(name: string): Promise<Engines>;
  servers(): Promise<McpServer[]>;
  /** Words to search, or what was pasted. */
  findServers(q: string, signal?: AbortSignal): Promise<FoundServer[]>;
  addServer(name: string, at: ServerAt): Promise<McpServer>;
  onServer(id: string, action: ServerAction): Promise<McpServer>;
  removeServer(id: string): Promise<void>;
  skills(): Promise<Skill[]>;
  skillText(dir: string): Promise<string>;
  /** Words to search, or a link. */
  findSkills(q: string, signal?: AbortSignal): Promise<FoundSkill[]>;
  lookAtSkill(skill: FoundSkill, signal?: AbortSignal): Promise<SkillLook>;
  addSkill(skill: FoundSkill, look: SkillLook): Promise<{ message: string }>;
  /** Without `dir` it is a new one. */
  saveSkill(skill: { dir?: string; name: string; description: string; text: string }): Promise<{ message: string }>;
  removeSkill(dir: string): Promise<{ message: string }>;
}

/** Said in the window when another engine is put in use, so everything that names it follows. */
const ENGINES_EVENT = "inspa:engines";
export function onEngines(heard: (now: Engines) => void): () => void {
  const hear = (e: Event) => heard((e as CustomEvent<Engines>).detail);
  window.addEventListener(ENGINES_EVENT, hear);
  return () => window.removeEventListener(ENGINES_EVENT, hear);
}

export function createExtrasApi(fetchImpl: typeof fetch = (...a) => fetch(...a)): ExtrasApi {
  const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const res = await fetchImpl(`/api/${path}`, init).catch((e: unknown) => {
      if (init?.signal?.aborted) throw e;
      throw new Error("Inspa isn't responding. Quit and reopen it.");
    });
    const reply = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res.ok || !reply) throw new Error(reply?.error ?? `Something went wrong (${res.status}). Try again.`);
    return reply;
  };
  const post = <T>(path: string, body: unknown, signal?: AbortSignal) =>
    call<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), ...(signal ? { signal } : {}) });
  const engine = (what: string, body: unknown) =>
    post<Engines>(`engines/${what}`, body).then((now) => {
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(ENGINES_EVENT, { detail: now }));
      return now;
    });
  const server = (what: string, body: unknown) => post<{ server: McpServer }>(`mcp-servers/${what}`, body).then((r) => r.server);
  return {
    engines: () => call<Engines>("engines"),
    useEngine: (id) => engine("use", { id }),
    newEngine: (name) => engine("new", { name }),
    servers: () => call<{ servers: McpServer[] }>("mcp-servers").then((r) => r.servers),
    findServers: (q, signal) => post<{ servers: FoundServer[] }>("mcp-servers/find", { q }, signal).then((r) => r.servers),
    addServer: (name, at) => server("add", { name, at }),
    onServer: (id, action) => (typeof action === "string" ? server(action, { id }) : server("allow", { id, ...action })),
    removeServer: async (id) => void (await post("mcp-servers/remove", { id })),
    skills: () => call<{ skills: Skill[] }>("skills").then((r) => r.skills),
    skillText: (dir) => call<{ text: string }>(`skills/text?dir=${encodeURIComponent(dir)}`).then((r) => r.text),
    findSkills: (q, signal) =>
      call<{ skills: FoundSkill[] }>(`skills/find?q=${encodeURIComponent(q)}`, { ...(signal ? { signal } : {}) }).then((r) => r.skills),
    lookAtSkill: ({ from, name, path, ref }, signal) =>
      call(`skills/look?${new URLSearchParams({ from, name, ...(path !== undefined ? { path } : {}), ...(ref ? { ref } : {}) })}`, {
        ...(signal ? { signal } : {}),
      }),
    addSkill: ({ from, ref }, { path, rev }) => post("skills/add", { from, path, rev, ...(ref ? { ref } : {}) }),
    saveSkill: (skill) => post("skills/save", skill),
    removeSkill: (dir) => post("skills/remove", { dir }),
  };
}
