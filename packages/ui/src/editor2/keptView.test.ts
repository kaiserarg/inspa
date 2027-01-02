import { afterEach, describe, expect, it, vi } from "vitest";
import { keepView } from "./keptView.js";

/** A browser's storage for one address. */
function storage(from: Record<string, string> = {}) {
  const map = new Map(Object.entries(from));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

type Kept = { rev: string; values: Record<string, string> } | null;

/** The server's two records, as the route keeps them. */
function server(start: { project?: Kept; person?: Kept; id?: string } = {}) {
  const kept: Record<string, Kept> = { project: start.project ?? null, person: start.person ?? null };
  const posts: Array<Record<string, unknown>> = [];
  let rev = 0;
  const ask = (async (_: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Response.json({ id: start.id ?? "one", name: "shop", ...kept });
    const body = JSON.parse(init.body as string) as Record<string, Record<string, string | null>>;
    posts.push(body);
    const out: Record<string, unknown> = {};
    for (const scope of ["project", "person"]) {
      if (!body[scope]) continue;
      const values = { ...kept[scope]?.values };
      for (const [k, v] of Object.entries(body[scope])) {
        if (v === null) delete values[k];
        else values[k] = v;
      }
      out[scope] = { was: kept[scope]?.rev ?? null, rev: `r${++rev}` };
      kept[scope] = { rev: `r${rev}`, values };
    }
    return Response.json(out);
  }) as typeof fetch;
  return { kept, posts, fetch: ask };
}

const page = { addEventListener: () => {}, removeEventListener: () => {} };
const CAMERA = "inspa.editor.camera:shop";
let stop = () => {};
afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe("the view across starts", () => {
  it("takes old values over once, and sends later changes and removals", async () => {
    vi.useFakeTimers();
    const s = server();
    const here = storage({ [CAMERA]: "old", "inspa.editor.welcomed": "1", "inspa.theme": "dark" });
    stop = await keepView({ fetch: s.fetch, storage: here, page });
    expect(s.kept.project?.values).toEqual({ [CAMERA]: "old" });
    expect(s.kept.person?.values).toEqual({ "inspa.editor.welcomed": "1" });
    here.setItem(CAMERA, "new");
    here.setItem("inspa:last-selection", "a");
    await vi.advanceTimersByTimeAsync(600);
    here.removeItem("inspa:last-selection");
    await vi.advanceTimersByTimeAsync(600);
    expect(s.kept.project?.values).toEqual({ [CAMERA]: "new" });
    const posts = s.posts.length;
    await vi.advanceTimersByTimeAsync(2000);
    expect(s.posts).toHaveLength(posts);
  });

  it("puts the server's copy on a new address", async () => {
    const s = server({ project: { rev: "a", values: { [CAMERA]: "kept" } }, person: { rev: "b", values: { "inspa.editor.leftWidth": "300" } } });
    const here = storage();
    stop = await keepView({ fetch: s.fetch, storage: here, page });
    expect([here.getItem(CAMERA), here.getItem("inspa.editor.leftWidth"), here.getItem("inspa.editor.owner")]).toEqual(["kept", "300", "shop"]);
    expect(s.posts).toEqual([]);
  });

  it("replaces what an address held from longer ago", async () => {
    const s = server({ project: { rev: "b", values: {} } });
    const here = storage({ [CAMERA]: "stale", "inspa.editor.rev.project": "a", "inspa.editor.projectId": "one" });
    stop = await keepView({ fetch: s.fetch, storage: here, page });
    expect(here.getItem(CAMERA)).toBeNull();
  });

  it("keeps this page's own after a reload that beat the last save", async () => {
    const s = server({ project: { rev: "a", values: { [CAMERA]: "before" } } });
    const here = storage({ [CAMERA]: "after", "inspa.editor.rev.project": "a", "inspa.editor.projectId": "one" });
    stop = await keepView({ fetch: s.fetch, storage: here, page });
    expect(here.getItem(CAMERA)).toBe("after");
    expect(s.kept.project?.values[CAMERA]).toBe("after");
  });

  it.each([
    ["the same name in another folder", { "inspa.editor.projectId": "other", "inspa.editor.owner": "shop" }],
    ["another project, from before folders were named", { "inspa.editor.owner": "blog" }],
  ])("takes nothing over from %s", async (_, marks) => {
    const s = server();
    const here = storage({ ...marks, [CAMERA]: "theirs" });
    stop = await keepView({ fetch: s.fetch, storage: here, page });
    expect(here.getItem(CAMERA)).toBeNull();
    expect(s.kept.project?.values).toEqual({});
  });

  it("changes nothing when the server keeps nothing or doesn't answer", async () => {
    for (const ask of [server({ id: "" }).fetch, (async () => Promise.reject(new Error("gone"))) as typeof fetch]) {
      const here = storage({ [CAMERA]: "mine" });
      stop = await keepView({ fetch: ask, storage: here, page });
      expect([...here.map]).toEqual([[CAMERA, "mine"]]);
    }
  });
});
