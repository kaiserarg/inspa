// @vitest-environment jsdom
import { toasts } from "@inspa/editor";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handSet } from "@inspa/editor";
import { ApiError } from "../api.js";
import type { MotionReadResponse } from "../api/motion.js";
import { motionApi } from "../api/motion.js";
import { afterEdits, codeChanged, inTurn, inspectorCommands, motionPrompt, watchProgress, writeDesign, writeDesigns } from "./hostInspector.js";

const read: MotionReadResponse = {
  enter: { preset: "fade", duration: 400, easing: "ease-out", delay: 0, writable: true },
  exit: {
    preset: "none",
    duration: 0,
    easing: "ease",
    delay: 0,
    writable: false,
    supported: false,
    reason: "Nothing on this page hides this, so it never leaves.",
  },
  hover: { preset: "none", others: true },
  transition: [
    {
      property: "background-color",
      durationMs: 200,
      easing: "ease-out",
      delayMs: 0,
    },
  ],
  states: {
    hover: [{ prop: "background-color", value: "var(--color-accent)" }],
  },
  source: "src/layout/Sidebar.css:58",
  system: "css",
  writable: true,
};

afterEach(() => vi.restoreAllMocks());

describe("MO-1 host: the Motion section over /api/motion", () => {
  it("reads with GET ?sel= and writes the patch with POST, answering the motion as it now reads", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, ...(init ? { init } : {}) });
      const body =
        init?.method === "POST"
          ? {
              ok: true,
              files: ["src/layout/Sidebar.css"],
              message: "Motion",
              step: 3,
              motion: read,
            }
          : { ok: true, ...read };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const api = motionApi({ base: "", fetchImpl } as never);
    const out = inspectorCommands(api as never);
    expect(await out.readMotion!({ src: "src/layout/Sidebar.tsx:53:9" })).toEqual(read);
    expect(calls[0]!.url).toBe("/api/motion?sel=src%2Flayout%2FSidebar.tsx%3A53%3A9");
    const patch = { states: { active: [{ prop: "scale", value: "0.97" }] } };
    expect(
      await out.writeMotion!({
        src: "src/layout/Sidebar.tsx:53:9",
        patch,
        route: "/",
      }),
    ).toEqual(read);
    expect(JSON.parse(String(calls[1]!.init!.body))).toEqual({
      sel: "src/layout/Sidebar.tsx:53:9",
      patch,
      route: "/",
    });
  });

  it("leaves a refusal the agent can do for the chat, and rejects the others", async () => {
    let reason = "no-rule";
    const api = {
      motionRead: async () => read,
      motionWrite: async () => {
        throw new ApiError("no rule", 422, reason);
      },
    };
    const out = inspectorCommands(api as never);
    const req = {
      src: "src/A.tsx:1:1",
      name: "button",
      patch: {
        transition: [
          {
            property: "opacity",
            durationMs: 120,
            easing: "ease-out",
            delayMs: 0,
          },
        ],
      },
    };
    expect(await out.writeMotion!(req)).toBeNull();
    // The bar shows a title; what the agent reads stays out of it.
    expect(handSet.getState().waiting).toMatchObject([{ title: "button · Motion", ask: motionPrompt("button", req.patch), src: "src/A.tsx:1:1" }]);
    handSet.setState({ waiting: [] });
    reason = "library";
    await expect(out.writeMotion!(req)).rejects.toThrow("no rule");
  });

  it("words the prompt plainly, with reduced motion in it", () => {
    expect(
      motionPrompt("Button", {
        transition: [
          {
            property: "transform",
            durationMs: 140,
            easing: "ease-out",
            delayMs: 20,
          },
        ],
        states: {
          active: [{ prop: "scale", value: "0.97" }],
          hover: [{ prop: "color", value: "" }],
        },
      }),
    ).toBe(
      "Give <Button> a transition on transform of 140 ms, easing ease-out, delay 20 ms; scale: 0.97 while pressed; no color on hover. Write it in the styling this element already uses (its CSS rule, CSS module or Tailwind classes), and respect prefers-reduced-motion.",
    );
  });
});

describe("writeDesign: the component or one use of it", () => {
  const change = [{ prop: "width", value: "156px", from: "116px" }];
  const sent = async (req: Parameters<typeof writeDesign>[2]) => {
    const styleEdit = vi.fn(async () => ({ files: [], message: "ok" }));
    expect(await writeDesign({ styleEdit }, null, req)).toBe(true);
    return (styleEdit.mock.calls[0] as unknown as [Record<string, unknown>])[0];
  };

  const src = "Button.tsx:10:10";
  const usage = "InvoicesPage.tsx:33:13";

  it("one use: the places it is used, and only that one", async () => {
    const sites = ["Row.tsx:4:5", usage];
    expect(await sent({ src, sites, appliesTo: "one", changes: change })).toMatchObject({ src, usage: "Row.tsx:4:5", only: true, sites });
    expect(await sent({ src, usage, appliesTo: "one", changes: change })).toMatchObject({ usage, only: true });
  });

  it("the component: the use only says which variant it shows", async () => {
    const req = await sent({ src, usage, sites: [usage], appliesTo: "component", changes: change });
    expect(req).toMatchObject({ src, use: usage });
    expect(req).not.toHaveProperty("usage");
  });

  it("in Tailwind the same, as classes", async () => {
    const tailwindEdit = vi.fn(async () => ({ files: [], message: "ok", offSystem: [] }));
    const write = (appliesTo: "one" | "component") => writeDesign({ tailwindEdit } as never, "tailwind", { src, sites: [usage], appliesTo, changes: change });
    await write("one");
    await write("component");
    const items = tailwindEdit.mock.calls.map((c) => (c as unknown as [{ items: unknown[] }])[0].items[0]);
    expect(items).toMatchObject([
      { src: usage, definition: src, sites: [usage] },
      { src, use: usage },
    ]);
  });
});

it("writes a second edit after the first one is done, and still after a refused one", async () => {
  const log: string[] = [];
  const styleEdit = vi.fn(async (r: { changes: { prop: string }[] }) => {
    const p = r.changes[0]!.prop;
    log.push(`start ${p}`);
    await new Promise((d) => setTimeout(d, 5));
    log.push(`end ${p}`);
    if (p === "color") throw new Error("no");
    return {};
  });
  const write = (prop: string) =>
    writeDesign({ styleEdit } as never, null, { src: "a.tsx:1:1", changes: [{ prop, value: "1", from: "" }], name: "p", isComponent: false });
  const r = await Promise.allSettled([write("color"), write("width")]);
  expect(r.map((x) => x.status)).toEqual(["rejected", "fulfilled"]);
  expect(log).toEqual(["start color", "end color", "start width", "end width"]);
});

it("a change that can't be saved says so, and why when the page is behind the file", async () => {
  const styleEdit = vi.fn().mockRejectedValue(new ApiError("Wait a moment, then try again.", 409, "stale-source"));
  const req = { src: "a.tsx:1:1", changes: [{ prop: "color", value: "red", from: "" }], name: "p", isComponent: false };
  await expect(writeDesign({ styleEdit } as never, null, req)).rejects.toThrow();
  expect(toasts.list().at(-1)?.text).toBe("Couldn't save the change. Wait a moment, then try again");
});

it("a change whose new design can't start says how to start it, without the command's output", async () => {
  const words =
    "`npm run dev` exited (code 1).\nWhat happened: A setting is missing.\nFix: Add `DATABASE_URL` to `.env.local`, then start again. Ask a developer.\n\nFrom its output:\n  Error: x";
  const styleEdit = vi.fn().mockRejectedValue(new ApiError(words, 502, "not-started"));
  const req = { src: "a.tsx:1:1", changes: [{ prop: "color", value: "red", from: "" }], name: "p", isComponent: false };
  await expect(writeDesign({ styleEdit } as never, null, req)).rejects.toThrow();
  expect(toasts.list().at(-1)?.text).toBe("Couldn't save the change. Couldn't start the new design. Add DATABASE_URL to .env.local, then start again");
});

describe("how far a change by hand is", () => {
  const page = () => window.dispatchEvent(new MessageEvent("message", { data: { type: "inspa:redrawn" }, source: null }));
  const follow = () => {
    const said: unknown[] = [];
    return { said, off: watchProgress((now) => said.push(now)) };
  };

  it("is on its way to the code until the last write ends, then to the page until one takes new code", async () => {
    const { said, off } = follow();
    await Promise.all([inTurn(async () => 1), inTurn(async () => 2)]);
    await vi.waitFor(() => expect(said).toEqual(["code", "page"]));
    page();
    expect(said).toEqual(["code", "page", null]);
    off();
  });

  it("waits for no page after a refusal, a step back with nothing to take back, or a page that was faster", async () => {
    const { said, off } = follow();
    await expect(inTurn(() => Promise.reject(new Error("no")))).rejects.toThrow("no");
    await vi.waitFor(() => expect(said).toEqual(["code", null]));
    await afterEdits(async () => undefined);
    await vi.waitFor(() => expect(said).toEqual(["code", null, "code", null]));
    await afterEdits(async () => (codeChanged(), page()));
    await vi.waitFor(() => expect(said).toEqual(["code", null, "code", null, "code", null]));
    off();
  });

  it("a style is on the page from the moment it is tried: the page is not said to be on its way", async () => {
    const { said, off } = follow();
    const req = { src: "a.tsx:1:1", changes: [{ prop: "color", value: "red", from: "" }], name: "p", isComponent: false };
    await writeDesign({ styleEdit: vi.fn().mockResolvedValue({}) } as never, null, req);
    await vi.waitFor(() => expect(said).toEqual(["code", "shown"]));
    page();
    expect(said).toEqual(["code", "shown", null]);
    off();
  });

  it("stops saying so when no page shows the change", async () => {
    vi.useFakeTimers();
    const { said, off } = follow();
    await inTurn(async () => 1);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(said).toEqual(["code", "page", null]);
    off();
    vi.useRealTimers();
  });
});

describe("one edit to several elements", () => {
  const change = { prop: "color", value: "red", from: "blue" };
  const badge = (n: number) => ({
    src: "src/Badge.tsx:4:3",
    usage: `src/App.tsx:${n}:5`,
    name: "Badge",
    isComponent: true,
    appliesTo: "one" as const,
    changes: [change],
    title: "Badge ×2 · Text color · blue → red",
    route: "/",
  });
  const reply = (refused: Array<{ index: number; reason: string; error: string }>) =>
    vi.fn(async (_: unknown) => ({ files: ["src/Badge.css"], message: "", refused }));

  it("goes in one request, each at its own use", async () => {
    const editSeveral = reply([]);
    expect(await writeDesigns({ editSeveral }, "plain CSS", [badge(1), badge(2)])).toBe(true);
    expect(editSeveral).toHaveBeenCalledExactlyOnceWith({
      edits: [1, 2].map((n) => ({
        kind: "style",
        src: "src/Badge.tsx:4:3",
        usage: `src/App.tsx:${n}:5`,
        only: true,
        sites: [`src/App.tsx:${n}:5`],
        changes: [change],
      })),
      title: "Badge ×2 · Text color · blue → red",
      route: "/",
    });
    await writeDesigns({ editSeveral }, "Tailwind CSS", [badge(1), badge(2)]);
    expect(editSeveral.mock.lastCall![0]).toMatchObject({ edits: [{ kind: "tailwind", src: "src/App.tsx:1:5", definition: "src/Badge.tsx:4:3" }, {}] });
  });

  it("an instance deep in a component goes with its way in, a change to the component with the use that was picked", async () => {
    const editSeveral = reply([]);
    const sites = ["src/Row.tsx:3:5", "src/App.tsx:9:5"];
    await writeDesigns({ editSeveral }, "Tailwind CSS", [
      { ...badge(1), usage: undefined, sites },
      { ...badge(2), appliesTo: "component" },
    ]);
    expect(editSeveral.mock.lastCall![0]).toMatchObject({
      edits: [
        { src: sites[0], definition: "src/Badge.tsx:4:3", sites },
        { src: "src/Badge.tsx:4:3", use: "src/App.tsx:2:5" },
      ],
    });
  });

  it("leaves only what the code can't take for the chat", async () => {
    const editSeveral = reply([
      { index: 1, reason: "no-rule", error: "" },
      { index: 0, reason: "unchanged", error: "" },
    ]);
    expect(await writeDesigns({ editSeveral }, null, [badge(1), badge(2)])).toBe(true);
    const { waiting } = handSet.getState();
    expect(waiting).toHaveLength(1);
    expect(waiting[0]!.src).toBe("src/App.tsx:2:5");
    handSet.setState({ waiting: [] });
  });

  it("fails when none could be saved", async () => {
    const all = [0, 1].map((index) => ({ index, reason: "invalid", error: "" }));
    await expect(writeDesigns({ editSeveral: reply(all) }, null, [badge(1), badge(2)])).rejects.toThrow("Couldn't save");
  });
});
