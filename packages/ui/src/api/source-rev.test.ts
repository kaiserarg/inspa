import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApi } from "./client.js";
import {
  bindBody,
  bindUrl,
  ignoreFrameWindow,
  noteFrameMessage,
  noteFollowed,
  noteHandEdit,
  noteFoundAgain,
  notePicked,
  onPlaceLost,
  noteTextAt,
  noteOwnEdit,
  noteTyping,
  noteSelectionUpdate,
  renewBody,
  resetSelection,
  SELECTION_TOKENS_HEADER,
  SELECTION_UPDATE_HEADER,
  tokenFor,
  withSelection,
} from "./source-rev.js";

const FILE = "src/qa/Twins.tsx";
const TWO = `${FILE}:5:7`;
const THREE = `${FILE}:6:7`;
/** Tokens of two texts of the file: R1 before a line was added, R2 after. */
const R1 = "1111111111111111";
const R2 = "2222222222222222";
const MARK = "aaaaaaaaaaaaaaaa";
const token = (location: string, rev: string, mark = MARK) => `${location}#${rev}.${mark}`;
const describeElement = (src: string, rev: string, extra: Record<string, unknown> = {}) => ({ src, tag: "li", tokens: { [src]: token(src, rev) }, ...extra });
const select = (src: string, rev: string, extra: Record<string, unknown> = {}) => ({
  type: "inspa:select",
  version: 1,
  ...describeElement(src, rev, extra),
});
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
const NO_TOKEN = {
  ok: false,
  reason: "stale-source",
  why: "no-token",
  error: "…",
};

// Before too: test files share their modules, and another one can leave something picked.
beforeEach(() => resetSelection());
afterEach(() => resetSelection());

describe("a selection made without inspa:select is proven again before its request goes (editor 2)", () => {
  it("asks the frames to describe the location the body names, and sends the proof the page gives", async () => {
    // Tokens held for an earlier selection (a Checks row); the canvas then selected another element.
    noteFrameMessage(select(TWO, R1));
    const posted: unknown[] = [];
    const frame = {
      contentWindow: {
        postMessage: (m: { type: string; src: string }) => {
          posted.push(m);
          // The page answers a select-src with the selection's description and its tokens.
          queueMicrotask(() => noteFrameMessage(select(m.src, R1)));
        },
      },
    };
    const sent: { headers?: unknown; body?: string }[] = [];
    const fetchImpl = (async (_i: unknown, init?: { body?: string; headers?: unknown }) => {
      sent.push(init ?? {});
      // The server holds a plain location to the header's tokens: refused until the body carries one.
      return init?.body?.includes("#") ? json(200, { ok: true }) : json(409, NO_TOKEN);
    }) as unknown as typeof fetch;
    const real = document.querySelectorAll.bind(document);
    (document as unknown as { querySelectorAll: unknown }).querySelectorAll = () => [frame];
    try {
      await withSelection(fetchImpl)("/api/edit", {
        method: "POST",
        // The second has its mark: a saved link of a prototype, which no page is asked about.
        body: JSON.stringify({ selection: { src: THREE }, link: { src: "src/Kept.tsx:4:7", mark: "0123456789abcdef" } }),
      });
    } finally {
      (document as unknown as { querySelectorAll: unknown }).querySelectorAll = real;
    }
    expect(posted).toEqual([{ type: "inspa:select-src", version: 1, src: THREE, stay: true }]);
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0]!.body!)).toEqual({
      selection: { src: token(THREE, R1) },
      link: { src: "src/Kept.tsx:4:7", mark: "0123456789abcdef" },
    });
  });

  it("goes as it is when the body names only locations the selection holds", async () => {
    noteFrameMessage(select(TWO, R1));
    const bodies: string[] = [];
    const fetchImpl = (async (_i: unknown, init?: { body?: string }) => {
      bodies.push(init?.body ?? "");
      return init?.body?.includes("#") ? json(200, { ok: true }) : json(409, NO_TOKEN);
    }) as unknown as typeof fetch;
    await withSelection(fetchImpl)("/api/edit", {
      method: "POST",
      body: JSON.stringify({ selection: { src: TWO } }),
    });
    expect(JSON.parse(bodies[bodies.length - 1]!)).toEqual({
      selection: { src: token(TWO, R1) },
    });
  });
});

describe("#1399: the inspector's read of a selection made without inspa:select carries its token (no build plugin)", () => {
  const USAGE = "src/qa/Page.tsx:9:5";
  /** A frame whose page answers `inspa:select-src` with the element's description and its tokens (its call site's too). */
  const withFrame = async <T>(run: (posted: { type: string; src: string }[]) => Promise<T>): Promise<T> => {
    const posted: { type: string; src: string }[] = [];
    const frame = {
      contentWindow: {
        postMessage: (m: { type: string; src: string }) => {
          posted.push(m);
          queueMicrotask(() =>
            noteFrameMessage(
              select(m.src, R1, {
                usage: USAGE,
                tokens: {
                  [m.src]: token(m.src, R1),
                  [USAGE]: token(USAGE, R1),
                },
              }),
            ),
          );
        },
      },
    };
    const real = document.querySelectorAll.bind(document);
    (document as unknown as { querySelectorAll: unknown }).querySelectorAll = () => [frame];
    try {
      return await run(posted);
    } finally {
      (document as unknown as { querySelectorAll: unknown }).querySelectorAll = real;
    }
  };
  /** A server without the plugin: `GET /api/text` refuses a location that is not its token. */
  const server = (urls: string[]) =>
    (async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      const q = new URL(url, "http://x").searchParams;
      const proven = [q.get("src"), q.get("usage")].every((v) => v === null || v.includes("#"));
      return proven ? json(200, { editable: true, text: "Home", src: q.get("src") }) : json(409, NO_TOKEN);
    }) as unknown as typeof fetch;

  it("with no tokens held, the refused read is proven by the page and goes again with the element's and its call site's tokens", async () => {
    const urls: string[] = [];
    const info = await withFrame(async (posted) => {
      const got = await createApi("", server(urls)).readText!(THREE, USAGE);
      // One proof: the page's answer for the element carries its call site's token too.
      expect(posted).toEqual([{ type: "inspa:select-src", version: 1, src: THREE, stay: true }]);
      return got;
    });
    expect(info).toMatchObject({ editable: true, text: "Home" });
    expect(urls).toHaveLength(2);
    const sent = new URL(urls[1]!, "http://x").searchParams;
    expect(sent.get("src")).toBe(token(THREE, R1));
    expect(sent.get("usage")).toBe(token(USAGE, R1));
  });

  it("with another element's tokens held, the read is proven too; from then on the path is proven before it goes", async () => {
    noteFrameMessage(select(TWO, R1));
    const urls: string[] = [];
    await withFrame(async () => {
      const api = createApi("", server(urls));
      expect(await api.readText!(THREE)).toMatchObject({ editable: true });
      expect(urls.map((u) => new URL(u, "http://x").searchParams.get("src"))).toEqual([THREE, token(THREE, R1)]);
      // The canvas selects another element (no inspa:select): its read goes proven at once, no refusal first.
      noteFrameMessage({ type: "inspa:deselect", version: 1 });
      const FOUR = `${FILE}:7:7`;
      expect(await api.readText!(FOUR)).toMatchObject({ editable: true });
      expect(urls.slice(2).map((u) => new URL(u, "http://x").searchParams.get("src"))).toEqual([token(FOUR, R1)]);
    });
  });

  it("while the designer types in a frame, nothing is proven there (a proof selects in the frame and would end the typing)", async () => {
    const urls: string[] = [];
    await withFrame(async (posted) => {
      const api = createApi("", server(urls));
      // The frame offers the heading's text for typing; an inspector read of another element goes meanwhile.
      noteTyping({ type: "inspa:text-request", version: 1, src: TWO });
      await expect(api.readText!(THREE)).rejects.toMatchObject({ status: 409 });
      expect(posted).toEqual([]);
      // A page-scan frame loading (#1615) does not end the canvas frame's typing.
      const scan = {};
      const undo = ignoreFrameWindow(scan);
      noteTyping({ type: "inspa:ready", version: 1 }, scan);
      undo();
      await expect(api.readText!(THREE)).rejects.toMatchObject({ status: 409 });
      expect(posted).toEqual([]);
      // The typing ends: the next read is proven again.
      noteTyping({ type: "inspa:text-commit", version: 1, src: TWO, text: "x" });
      expect(await api.readText!(THREE)).toMatchObject({ editable: true });
      expect(posted).toEqual([{ type: "inspa:select-src", version: 1, src: THREE, stay: true }]);
    });
  });

  it("typing that begins while one location is proven stops the proofs still to come", async () => {
    const urls: string[] = [];
    const posted: { type: string; src: string }[] = [];
    // The page proves the element alone (no call-site token), and its frame offers text for typing as it does.
    const frame = {
      contentWindow: {
        postMessage: (m: { type: string; src: string }) => {
          posted.push(m);
          queueMicrotask(() => {
            noteFrameMessage(select(m.src, R1));
            noteTyping({ type: "inspa:text-request", version: 1, src: m.src });
          });
        },
      },
    };
    const real = document.querySelectorAll.bind(document);
    (document as unknown as { querySelectorAll: unknown }).querySelectorAll = () => [frame];
    try {
      await createApi("", server(urls)).readText!(THREE, USAGE).catch(() => undefined);
    } finally {
      (document as unknown as { querySelectorAll: unknown }).querySelectorAll = real;
    }
    // The element was asked; its call site was not, since the frame's typing had begun by then.
    expect(posted).toEqual([{ type: "inspa:select-src", version: 1, src: THREE, stay: true }]);
  });

  it("a read the server answers is passed on as it was (a page of the build plugin): nothing is proven", async () => {
    const urls: string[] = [];
    await withFrame(async (posted) => {
      const ok = (async (input: RequestInfo | URL) => (urls.push(String(input)), json(200, { editable: true, text: "Home" }))) as unknown as typeof fetch;
      expect(await createApi("", ok).readText!(THREE)).toMatchObject({
        editable: true,
      });
      expect(posted).toEqual([]);
    });
    expect(urls).toEqual([`/api/text?src=${encodeURIComponent(THREE)}`]);
  });
});

describe("#1586: with no tokens held, the composer's prompt on a project without the build plugin is proven by the page and lands (editor 2)", () => {
  /** Frames that answer `inspa:select-src` as `answer` says, recording what they were asked. */
  const withFrames = async <T>(answer: (src: string) => unknown, run: (posted: unknown[]) => Promise<T>): Promise<T> => {
    const posted: unknown[] = [];
    const frame = {
      contentWindow: {
        postMessage: (m: { type: string; src: string }) => {
          posted.push(m);
          queueMicrotask(() => noteFrameMessage(answer(m.src)));
        },
      },
    };
    const real = document.querySelectorAll.bind(document);
    (document as unknown as { querySelectorAll: unknown }).querySelectorAll = () => [frame];
    try {
      return await run(posted);
    } finally {
      (document as unknown as { querySelectorAll: unknown }).querySelectorAll = real;
    }
  };
  const recording = () => {
    const sent: { body?: string; headers?: HeadersInit }[] = [];
    const fetchImpl = (async (_i: unknown, init?: { body?: string; headers?: HeadersInit }) => {
      sent.push(init ?? {});
      // A project without the build plugin: a location is refused unless the body or the header carries its token.
      return init?.body?.includes("#") || new Headers(init?.headers).get(SELECTION_TOKENS_HEADER)?.includes("%23")
        ? json(200, { ok: true })
        : json(409, NO_TOKEN);
    }) as unknown as typeof fetch;
    return { sent, fetchImpl };
  };

  it("the first prompt, refused for want of a token, is proven by the page once and goes again bound: it lands", async () => {
    expect(tokenFor(THREE)).toBeUndefined();
    const { sent, fetchImpl } = recording();
    const given = { method: "POST", body: JSON.stringify({ prompt: "make it red", selection: { src: THREE } }) };
    const res = await withFrames(
      (src) => select(src, R1),
      async (posted) => {
        const res = await withSelection(fetchImpl)("/api/edit", given);
        expect(posted).toEqual([{ type: "inspa:select-src", version: 1, src: THREE, stay: true }]);
        return res;
      },
    );
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(2);
    // Nothing was held: the first went exactly as it was given, with no tokens header.
    expect(sent[0]).toEqual(given);
    // Then with the page's proof, in the body and in the header.
    expect(JSON.parse(sent[1]!.body!)).toEqual({ prompt: "make it red", selection: { src: token(THREE, R1) } });
    expect(new Headers(sent[1]!.headers).get(SELECTION_TOKENS_HEADER)).toBe(encodeURIComponent(JSON.stringify({ [THREE]: token(THREE, R1) })));
    // The proof is the selection's token from then on.
    expect(tokenFor(THREE)).toBe(token(THREE, R1));
  });

  it("a later prompt with nothing held again is proven before it goes, and lands with one request", async () => {
    const { sent, fetchImpl } = recording();
    const prompt = (src: string) => ({ method: "POST", body: JSON.stringify({ prompt: "and bigger", selection: { src } }) });
    await withFrames(
      (src) => select(src, R1),
      async (posted) => {
        await withSelection(fetchImpl)("/api/edit", prompt(THREE));
        // The canvas deselects, then selects another element through the overlay's boxes (no inspa:select).
        noteFrameMessage({ type: "inspa:deselect", version: 1 });
        expect(tokenFor(THREE)).toBeUndefined();
        sent.length = 0;
        expect((await withSelection(fetchImpl)("/api/edit", prompt(TWO))).status).toBe(200);
        expect(posted.at(-1)).toEqual({ type: "inspa:select-src", version: 1, src: TWO, stay: true });
      },
    );
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0]!.body!).selection).toEqual({ src: token(TWO, R1) });
  });

  it("#1700: a first prompt that went bound after a proof (another element's tokens held) teaches the path: the next with nothing held is proven before it goes", async () => {
    const { sent, fetchImpl } = recording();
    const prompt = (src: string) => ({ method: "POST", body: JSON.stringify({ prompt: "say Hello", selection: { src } }) });
    const ROOT = `${FILE}:2:3`;
    await withFrames(
      (src) => select(src, R1),
      async (posted) => {
        // Another element's tokens are held: the first prompt is proven first and never refused.
        noteFrameMessage(select(TWO, R1));
        expect((await withSelection(fetchImpl)("/api/edit", prompt(THREE))).status).toBe(200);
        expect(sent).toHaveLength(1);
        expect(JSON.parse(sent[0]!.body!).selection).toEqual({ src: token(THREE, R1) });
        // The page reloads (the file went back), and the screen is focused through the overlay (no inspa:select).
        noteFrameMessage({ type: "inspa:ready", version: 1 });
        expect(tokenFor(THREE)).toBeUndefined();
        sent.length = 0;
        expect((await withSelection(fetchImpl)("/api/edit", prompt(ROOT))).status).toBe(200);
        expect(posted.at(-1)).toEqual({ type: "inspa:select-src", version: 1, src: ROOT, stay: true });
      },
    );
    // One request, bound: no refusal for want of a token.
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0]!.body!).selection).toEqual({ src: token(ROOT, R1) });
  });

  it("a request the server takes as it is (a route that only stores a location, a page of the build plugin) asks no frame and goes as it was given", async () => {
    const seen: unknown[] = [];
    const given = { method: "POST", body: JSON.stringify({ src: THREE, text: "a note" }) };
    const posted = await withFrames(
      (src) => select(src, R1),
      async (posted) => (
        await withSelection(async (input: RequestInfo | URL, i?: RequestInit) => (seen.push([input, i]), json(200, {})))("/api/notes", given), posted
      ),
    );
    expect(posted).toEqual([]);
    expect(seen).toEqual([["/api/notes", given]]);
  });
});

describe("a token belongs to the selection it came with", () => {
  it("is taken with inspa:select, and nothing the frame says later about that location replaces it", () => {
    noteFrameMessage(select(TWO, R1));
    expect(tokenFor(TWO)).toBe(token(TWO, R1));
    // The file gets a new text. The frame now describes whatever is at 5:7 (another element) with the
    // new text's identity: on a hover, in the layers tree, in any message that is not a selection.
    noteFrameMessage({
      type: "inspa:hover",
      version: 1,
      element: describeElement(TWO, R2),
    });
    noteFrameMessage({
      type: "inspa:tree",
      version: 1,
      nodes: [describeElement(TWO, R2), { src: THREE, tokens: { [THREE]: token(THREE, R2) } }],
    });
    noteFrameMessage({
      type: "inspa:computed-style",
      version: 1,
      ...describeElement(TWO, R2),
    });
    // A table by location would now hold the newer rev for 5:7. The selection still has its own token,
    // which the server refuses (the file is R2): the edit cannot land on the element that moved in.
    expect(tokenFor(TWO)).toBe(token(TWO, R1));
    expect(tokenFor(THREE)).toBeUndefined();
    expect(JSON.parse(bindBody(JSON.stringify({ src: TWO, other: THREE })))).toEqual({ src: token(TWO, R1), other: THREE });
  });

  it("holds the place the component round the element is used too", () => {
    const site = "src/Page.tsx:9:5";
    noteFrameMessage(select(TWO, R1, { tokens: { [TWO]: token(TWO, R1), [site]: token(site, R2) } }));
    expect(tokenFor(site)).toBe(token(site, R2));
  });

  it("the next selection replaces it whole; a lost selection, a deselect or a page load drops it", () => {
    const usage = "src/App.tsx:9:5";
    noteFrameMessage(
      select(TWO, R1, {
        usage,
        tokens: { [TWO]: token(TWO, R1), [usage]: token(usage, R2) },
        multi: [describeElement(THREE, R1)],
      }),
    );
    expect([tokenFor(TWO), tokenFor(usage), tokenFor(THREE)]).toEqual([token(TWO, R1), token(usage, R2), token(THREE, R1)]);
    noteFrameMessage(select(THREE, R2));
    expect([tokenFor(TWO), tokenFor(usage), tokenFor(THREE)]).toEqual([undefined, undefined, token(THREE, R2)]);
    for (const gone of ["inspa:deselect", "inspa:selection-lost", "inspa:ready"]) {
      noteFrameMessage(select(TWO, R1));
      noteFrameMessage({ type: gone, version: 1 });
      expect([gone, tokenFor(TWO)]).toEqual([gone, undefined]);
    }
  });

  it("is kept when a page-scan frame loads, loses a selection or selects; a load of the selection's own frame drops it (#1615)", () => {
    // A: the canvas frame. B: a hidden frame scanning the app's pages (hostPages.ts registers it).
    const canvas = {};
    const scan = {};
    const undo = ignoreFrameWindow(scan);
    noteFrameMessage(select(TWO, R1), canvas);
    for (const message of [
      { type: "inspa:ready", version: 1 },
      { type: "inspa:selection-lost", version: 1 },
      select(THREE, R2),
      { type: "inspa:deselect", version: 1 },
    ])
      noteFrameMessage(message, scan);
    expect([tokenFor(TWO), tokenFor(THREE)]).toEqual([token(TWO, R1), undefined]);
    noteFrameMessage({ type: "inspa:ready", version: 1 }, canvas);
    expect(tokenFor(TWO)).toBeUndefined();
    // Once taken back off the list, the frame is heard again.
    undo();
    noteFrameMessage(select(THREE, R2), scan);
    expect(tokenFor(THREE)).toBe(token(THREE, R2));
  });

  it("is dropped by the load of the frame that replaced the selection's own on the canvas", () => {
    const old = { closed: false };
    noteFrameMessage(select(TWO, R1), old);
    noteFrameMessage({ type: "inspa:ready", version: 1 }, {});
    expect(tokenFor(TWO)).toBe(token(TWO, R1));
    old.closed = true;
    noteFrameMessage({ type: "inspa:ready", version: 1 }, {});
    expect(tokenFor(TWO)).toBeUndefined();
  });

  it("only the frame that gave the selection says it is gone; another frame's select replaces it (#1615)", () => {
    const a = {};
    const b = {};
    for (const gone of ["inspa:ready", "inspa:deselect", "inspa:selection-lost"]) {
      noteFrameMessage(select(TWO, R1), a);
      // Another frame on the canvas (a second screen, a proposal) loading or losing a selection of its own.
      noteFrameMessage({ type: gone, version: 1 }, b);
      expect([gone, tokenFor(TWO)]).toEqual([gone, token(TWO, R1)]);
      noteFrameMessage({ type: gone, version: 1 }, a);
      expect([gone, tokenFor(TWO)]).toEqual([gone, undefined]);
    }
    noteFrameMessage(select(TWO, R1), a);
    noteFrameMessage(select(THREE, R2), b);
    expect([tokenFor(TWO), tokenFor(THREE)]).toEqual([undefined, token(THREE, R2)]);
    // Now B's: A's load says nothing of it, B's own does.
    noteFrameMessage({ type: "inspa:ready", version: 1 }, a);
    expect(tokenFor(THREE)).toBe(token(THREE, R2));
    noteFrameMessage({ type: "inspa:deselect", version: 1 }, b);
    expect(tokenFor(THREE)).toBeUndefined();
  });

  it("a selection of the build plugin's page has none; a token that is not for its own location is not taken", () => {
    noteFrameMessage(select(TWO, R1));
    noteFrameMessage({ type: "inspa:select", version: 1, src: TWO, tag: "li" });
    expect(tokenFor(TWO)).toBeUndefined();
    for (const bad of [
      null,
      "x",
      3,
      { type: "other", ...describeElement(TWO, R1) },
      { type: "inspa:select", src: TWO, tokens: { [TWO]: token(THREE, R1) } },
      { type: "inspa:select", src: TWO, tokens: { [TWO]: "nonsense" } },
      { type: "inspa:select", src: "not a location", tokens: {} },
    ]) {
      noteFrameMessage(bad);
      expect(tokenFor(TWO)).toBeUndefined();
    }
  });

  it("the server's answer after its own edit gives the new token of a location of the selection, and of no other", () => {
    noteFrameMessage(select(TWO, R1));
    noteSelectionUpdate(
      encodeURIComponent(
        JSON.stringify({
          [TWO]: token(TWO, R2, "bbbbbbbbbbbbbbbb"),
          [THREE]: token(THREE, R2),
          "x:1:1": "nonsense",
        }),
      ),
    );
    expect(tokenFor(TWO)).toBe(token(TWO, R2, "bbbbbbbbbbbbbbbb"));
    expect(tokenFor(THREE)).toBeUndefined();
    noteSelectionUpdate(encodeURIComponent(JSON.stringify({ [TWO]: token(THREE, R2) }))); // a token for another place
    noteSelectionUpdate("%E0%A4%A");
    noteSelectionUpdate(null);
    expect(tokenFor(TWO)).toBe(token(TWO, R2, "bbbbbbbbbbbbbbbb"));
  });
});

describe("binding a request", () => {
  it("replaces each location it names by its token, anywhere in the body and in the query, and nothing else", () => {
    noteFrameMessage(select(TWO, R1, { multi: [describeElement(THREE, R1)] }));
    expect(
      JSON.parse(
        bindBody(
          JSON.stringify({
            src: TWO,
            text: "CHANGED 10:30:00",
            srcs: [THREE, "src/Other.tsx:1:1"],
            deep: { any: { name: TWO } },
          }),
        ),
      ),
    ).toEqual({
      src: token(TWO, R1),
      text: "CHANGED 10:30:00",
      srcs: [token(THREE, R1), "src/Other.tsx:1:1"],
      deep: { any: { name: token(TWO, R1) } },
    });
    const untouched = JSON.stringify({ src: "src/Other.tsx:1:1", text: "x" });
    expect(bindBody(untouched)).toBe(untouched);
    expect(bindBody("not json")).toBe("not json");
    expect(bindUrl(`/api/text?src=${encodeURIComponent(TWO)}&text=hello`)).toBe(`/api/text?src=${encodeURIComponent(token(TWO, R1))}&text=hello`);
    expect(bindUrl("/api/text?src=other")).toBe("/api/text?src=other");
  });
});

describe("requests", () => {
  const record = (answers: (bound: boolean) => Response) => {
    const calls: { url: string; body: unknown }[] = [];
    const fetchImpl = withSelection(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as { src?: string }) : undefined;
      calls.push({ url: String(input), body });
      return answers(typeof body?.src === "string" ? body.src.includes("#") : String(input).includes("%23"));
    });
    return { calls, fetchImpl };
  };
  const init = (body: unknown) => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  it("with no tokens (a page of the build plugin) a request is passed on exactly as it was given", async () => {
    const seen: unknown[] = [];
    const given = init({ src: TWO });
    await withSelection(async (input: RequestInfo | URL, i?: RequestInit) => (seen.push([input, i]), json(200, {})))("/api/text-edit", given);
    expect(seen).toEqual([["/api/text-edit", given]]);
  });

  it("a route that needs a token says so; the request goes again with it, and that path gets tokens at once from then on", async () => {
    noteFrameMessage(select(TWO, R1));
    const { calls, fetchImpl } = record((bound) => (bound ? json(200, { ok: true }) : json(409, NO_TOKEN)));
    expect((await fetchImpl("/api/text-edit", init({ src: TWO, text: "a" }))).status).toBe(200);
    expect(calls.map((c) => (c.body as { src: string }).src)).toEqual([TWO, token(TWO, R1)]);
    await fetchImpl("/api/text-edit", init({ src: TWO, text: "b" }));
    expect(calls.map((c) => (c.body as { src: string }).src)).toEqual([TWO, token(TWO, R1), token(TWO, R1)]);
    // A read by location (the query) works the same way.
    await fetchImpl(`/api/text?src=${encodeURIComponent(TWO)}`);
    expect(calls.slice(3).map((c) => c.url)).toEqual([`/api/text?src=${encodeURIComponent(TWO)}`, `/api/text?src=${encodeURIComponent(token(TWO, R1))}`]);
  });

  it("a route that does not ask for tokens never gets one in place of a location (notes, the selection for MCP)", async () => {
    noteFrameMessage(select(TWO, R1));
    const { calls, fetchImpl } = record(() => json(200, { ok: true }));
    await fetchImpl("/api/notes", init({ src: TWO, text: "a note" }));
    await fetchImpl("/api/notes", init({ src: TWO, text: "another" }));
    expect(calls.map((c) => (c.body as { src: string }).src)).toEqual([TWO, TWO]);
  });

  it("#1754: every request carries the selection's tokens in a header, so a plain location is held to them from the first request on (with the build plugin too)", async () => {
    noteFrameMessage(select(TWO, R1));
    const headers: (string | null)[] = [];
    const fetchImpl = withSelection(async (_input: RequestInfo | URL, i?: RequestInit) => {
      headers.push(new Headers(i?.headers).get(SELECTION_TOKENS_HEADER));
      return json(
        200,
        { ok: true },
        {
          [SELECTION_UPDATE_HEADER]: encodeURIComponent(JSON.stringify({ [TWO]: token(TWO, R2) })),
        },
      );
    });
    await fetchImpl("/api/notes", init({ src: TWO, text: "a note" }));
    expect(headers).toEqual([encodeURIComponent(JSON.stringify({ [TWO]: token(TWO, R1) }))]);
    // An edit the server held to that token says its new one, on a path that never asked for tokens too.
    expect(tokenFor(TWO)).toBe(token(TWO, R2));
    // The content type and the rest of the request are as they were given.
    expect(
      new Headers(
        (
          await (async () => {
            let seen: RequestInit | undefined;
            await withSelection(async (_input: RequestInfo | URL, i?: RequestInit) => ((seen = i), json(200, {})))("/api/x", init({ a: 1 }));
            return seen;
          })()
        )?.headers,
      ).get("content-type"),
    ).toBe("application/json");
  });

  it("#1754: refused because the preview is behind, the request waits for the page to prove the selection again and goes once more; without that the refusal stands", async () => {
    const BEHIND = {
      ok: false,
      reason: "stale-source",
      why: "rev",
      at: TWO,
      error: "…",
    };
    noteFrameMessage(select(TWO, R1));
    const sent: (string | null)[] = [];
    const fetchImpl = withSelection(async (_input: RequestInfo | URL, i?: RequestInit) => {
      const header = new Headers(i?.headers).get(SELECTION_TOKENS_HEADER);
      sent.push(header);
      return header?.includes(R2) ? json(200, { ok: true }) : json(409, BEHIND);
    }, 2000);
    const pending = fetchImpl("/api/edit", init({ src: TWO, prompt: "x" }));
    await new Promise((r) => setTimeout(r, 20));
    // The hot update of the first edit lands: the page proves the same element for the new text.
    noteFrameMessage({
      type: "inspa:selection-proof",
      version: 1,
      element: describeElement(TWO, R2),
      extras: [],
    });
    expect((await pending).status).toBe(200);
    expect(sent).toHaveLength(2);
    // A page that does not catch up (its hot update failed): the refusal, after the wait, and nothing sent again.
    const stuck = withSelection(async () => json(409, { ...BEHIND }), 30);
    sent.length = 0;
    expect((await stuck("/api/edit", init({ src: TWO }))).status).toBe(409);
  });

  it("#1754, QA on PR #1781: a write goes again only for the same source at that place; a read for the element as the page proves it now", async () => {
    const BEHIND = {
      ok: false,
      reason: "stale-source",
      why: "rev",
      at: TWO,
      error: "…",
    };
    const sent: string[] = [];
    const server = async (_input: RequestInfo | URL, i?: RequestInit) => {
      const header = new Headers(i?.headers).get(SELECTION_TOKENS_HEADER) ?? "";
      sent.push(`${i?.method ?? "GET"} ${header.includes(R2) ? "R2" : "R1"}`);
      return header.includes(R2) ? json(200, { ok: true }) : json(409, BEHIND);
    };
    // The page proves the selected element again with another mark at that place (the element itself changed).
    const changedThere = () =>
      noteFrameMessage({
        type: "inspa:selection-proof",
        version: 1,
        element: {
          src: TWO,
          tokens: { [TWO]: token(TWO, R2, "bbbbbbbbbbbbbbbb") },
        },
        extras: [],
      });
    noteFrameMessage(select(TWO, R1));
    const write = withSelection(server, 2000)("/api/edit", init({ src: TWO }));
    await new Promise((r) => setTimeout(r, 20));
    changedThere();
    expect((await write).status).toBe(409);
    expect(sent).toEqual(["POST R1"]);
    sent.length = 0;
    noteFrameMessage(select(TWO, R1));
    const read = withSelection(server, 2000)(`/api/direct-support?src=${encodeURIComponent(TWO)}`);
    await new Promise((r) => setTimeout(r, 20));
    changedThere();
    expect((await read).status).toBe(200);
    expect(sent).toEqual(["GET R1", "GET R2"]);
  });

  it("#1754: the next prompt, sent after Inspa's own edit of the element and before its hot update lands, waits for it and goes with the new token", async () => {
    // e2e/figma-frame.spec.ts on a busy runner: the agent's first prompt changed the selected element itself
    // (its mark), the designer sends the next one at once, and the page proves the element again seconds later.
    const BEHIND = {
      ok: false,
      reason: "stale-source",
      why: "rev",
      at: TWO,
      error: "…",
    };
    const sent: string[] = [];
    const server = async (_input: RequestInfo | URL, i?: RequestInit) => {
      const header = new Headers(i?.headers).get(SELECTION_TOKENS_HEADER) ?? "";
      sent.push(header.includes(R2) ? "R2" : "R1");
      return header.includes(R2) ? json(200, { ok: true }) : json(409, BEHIND);
    };
    const proven = () =>
      noteFrameMessage({
        type: "inspa:selection-proof",
        version: 1,
        element: {
          src: TWO,
          tokens: { [TWO]: token(TWO, R2, "bbbbbbbbbbbbbbbb") },
        },
        extras: [],
      });
    noteFrameMessage(select(TWO, R1));
    noteOwnEdit([FILE, "src/other.css"]);
    // The wait is the own edit's, not the shorter one for a hot update Inspa knows nothing of.
    const write = withSelection(server, 10, 2000)("/api/edit", init({ src: TWO, prompt: "now the footer" }));
    await new Promise((r) => setTimeout(r, 60));
    proven();
    expect((await write).status).toBe(200);
    expect(sent).toEqual(["R1", "R2"]);
    // A token the page proved after the edit is not the edit's: a change at that place is a refusal again.
    sent.length = 0;
    const again = withSelection(async (_input: RequestInfo | URL, i?: RequestInit) => {
      sent.push("sent");
      return new Headers(i?.headers).get(SELECTION_TOKENS_HEADER)?.includes("cccccccccccccccc")
        ? json(200, { ok: true })
        : json(409, { ...BEHIND, why: "mark" });
    }, 2000)("/api/edit", init({ src: TWO }));
    await new Promise((r) => setTimeout(r, 20));
    noteFrameMessage({
      type: "inspa:selection-proof",
      version: 1,
      element: {
        src: TWO,
        tokens: { [TWO]: token(TWO, R2, "cccccccccccccccc") },
      },
      extras: [],
    });
    expect((await again).status).toBe(409);
    expect(sent).toEqual(["sent"]);
    // An own edit of another file says nothing about this location.
    resetSelection();
    noteFrameMessage(select(TWO, R1));
    noteOwnEdit(["src/other.tsx"]);
    sent.length = 0;
    const elsewhere = withSelection(server, 2000)("/api/edit", init({ src: TWO }));
    await new Promise((r) => setTimeout(r, 20));
    proven();
    expect((await elsewhere).status).toBe(409);
    expect(sent).toEqual(["R1"]);
  });

  it("#1754: a body that kept a token of the selection (a queued edit) goes with the token the page proved since; other tokens are kept", () => {
    noteFrameMessage(select(TWO, R1));
    noteFrameMessage({
      type: "inspa:selection-proof",
      version: 1,
      element: describeElement(TWO, R2),
      extras: [],
    });
    const other = token(THREE, R1);
    expect(
      JSON.parse(
        renewBody(
          JSON.stringify({
            selection: { src: TWO, tokens: { [TWO]: token(TWO, R1) } },
            other,
          }),
        ),
      ),
    ).toEqual({
      selection: { src: TWO, tokens: { [TWO]: token(TWO, R2) } },
      other,
    });
  });

  it("#1754: the page's later proof of the same selection (a hot update it applied) replaces its tokens; one for another location is not taken", () => {
    noteFrameMessage(select(TWO, R1));
    noteFrameMessage({
      type: "inspa:selection-proof",
      version: 1,
      element: describeElement(TWO, R2),
      extras: [describeElement(THREE, R2)],
    });
    expect(tokenFor(TWO)).toBe(token(TWO, R2));
    expect(tokenFor(THREE)).toBeUndefined();
  });

  it("the request that goes again is the one that was made: bound when it was first sent, not from what the selection is by then", async () => {
    noteFrameMessage(select(TWO, R1));
    const sent: string[] = [];
    const fetchImpl = withSelection(async (_input: RequestInfo | URL, i?: RequestInit) => {
      const src = (JSON.parse(String(i?.body)) as { src: string }).src;
      sent.push(src);
      if (src.includes("#")) return json(200, { ok: true });
      // While the plain request is being refused, the selection changes: the page now says 5:7 with a newer text.
      noteFrameMessage(select(TWO, R2));
      return json(409, NO_TOKEN);
    });
    await fetchImpl("/api/text-edit", init({ src: TWO, text: "a" }));
    expect(sent).toEqual([TWO, token(TWO, R1)]);
  });

  it("any other refusal is the answer: it is not sent again", async () => {
    noteFrameMessage(select(TWO, R1));
    const { calls, fetchImpl } = record(() =>
      json(409, {
        ok: false,
        reason: "stale-source",
        why: "rev",
        error: "The preview is behind your files",
      }),
    );
    const res = await fetchImpl("/api/text-edit", init({ src: TWO, text: "a" }));
    expect(res.status).toBe(409);
    expect(calls).toHaveLength(1);
    const busy = record(() => json(409, { ok: false, reason: "busy" }));
    await busy.fetchImpl("/api/prop-edit", init({ src: TWO }));
    expect(busy.calls).toHaveLength(1);
  });

  it("QA round 3, defect 2 as the UI lives it: after its own edit the held location has the server's new token, or none that passes", async () => {
    noteFrameMessage(select(TWO, R1));
    let update: Record<string, string> | null = {
      [TWO]: token(TWO, R2, "cccccccccccccccc"),
    };
    const { calls, fetchImpl } = record((bound) =>
      bound
        ? json(
            200,
            { ok: true },
            update
              ? {
                  [SELECTION_UPDATE_HEADER]: encodeURIComponent(JSON.stringify(update)),
                }
              : {},
          )
        : json(409, NO_TOKEN),
    );
    // A prop edit: the place did not move, the server says its new token, and the next edit sends that one.
    await fetchImpl("/api/prop-edit", init({ src: TWO, name: "title" }));
    await fetchImpl("/api/prop-edit", init({ src: TWO, name: "title" }));
    expect((calls.at(-1)!.body as { src: string }).src).toBe(token(TWO, R2, "cccccccccccccccc"));
    // A delete: the server gives no token. The location keeps the one it had, which the server now refuses.
    update = null;
    await fetchImpl("/api/prop-edit", init({ src: TWO, name: "title" }));
    expect(tokenFor(TWO)).toBe(token(TWO, R2, "cccccccccccccccc"));
  });

  it("the API client sends the token with a prop edit, and the server's refusal is the error the designer reads", async () => {
    noteFrameMessage(select(TWO, R1));
    const sent: string[] = [];
    const refusal =
      "The preview is behind your files: this element's file has changed since the preview drew it. Reload the preview, then select the element again.";
    const api = createApi("", async (_input, i) => {
      const src = (JSON.parse(String(i?.body)) as { src: string }).src;
      sent.push(src);
      return src.includes("#")
        ? json(409, {
            ok: false,
            reason: "stale-source",
            why: "rev",
            error: refusal,
          })
        : json(409, NO_TOKEN);
    });
    const result = await api.editProp!({
      src: TWO,
      name: "title",
      value: { kind: "string", value: "RENAMED" },
    }).then(
      (value) => ({ value }),
      (error: Error) => ({ error: error.message }),
    );
    expect(sent).toEqual([TWO, token(TWO, R1)]);
    expect(JSON.stringify(result)).toContain("Reload the preview");
  });
});

describe("edits made straight on the files, one after the other (no build plugin)", () => {
  const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

  it("the next one waits for the one before, and a refused or failed one does not stop it", async () => {
    const answers: ((r: Response) => void)[] = [];
    const paths: string[] = [];
    const fetchImpl = withSelection(((input: RequestInfo | URL) => {
      paths.push(String(input));
      return new Promise<Response>((done) => answers.push(done));
    }) as typeof fetch);
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const first = fetchImpl("/api/style-edit", post({}));
    const undo = fetchImpl("/api/session/undo", post({}));
    void fetchImpl("/api/notes", post({}));
    await tick();
    expect(paths).toEqual(["/api/style-edit", "/api/notes"]);
    answers[0]!(json(422, { ok: false }));
    expect((await first).status).toBe(422);
    await tick();
    expect(paths).toEqual(["/api/style-edit", "/api/notes", "/api/session/undo"]);
    answers[2]!(json(200, { ok: true }));
    expect((await undo).status).toBe(200);
  });

  it("after an undo of the element's file, a read for it waits for the page's new proof instead of being refused", async () => {
    noteFrameMessage(select(TWO, R1));
    const reads: (string | null)[] = [];
    const fetchImpl = withSelection(async (input: RequestInfo | URL, i?: RequestInit) => {
      if (String(input) === "/api/session/undo") return json(200, { ok: true, files: [FILE] });
      reads.push(new Headers(i?.headers).get(SELECTION_TOKENS_HEADER));
      return json(200, { ok: true });
    });
    await fetchImpl("/api/session/undo", post({}));
    const read = fetchImpl(`/api/motion?sel=${encodeURIComponent(TWO)}`);
    await new Promise((r) => setTimeout(r, 20));
    expect(reads).toEqual([]);
    noteFrameMessage({ type: "inspa:selection-proof", version: 1, element: describeElement(TWO, R2), extras: [] });
    expect((await read).status).toBe(200);
    expect(reads).toHaveLength(1);
    expect(reads[0]).toContain(R2);
  });

  it("an edit after the one that swapped the page in is not held for the old page, which is gone", async () => {
    const old = { closed: false };
    noteFrameMessage(select(TWO, R1), old);
    const sent: string[] = [];
    const fetchImpl = withSelection(async (input: RequestInfo | URL, i?: RequestInit) => {
      sent.push(String(i?.body));
      return json(200, { ok: true, files: [FILE] });
    });
    // The design's page says it is ready before the first edit is answered, while the old page is still up.
    noteFrameMessage({ type: "inspa:ready", version: 1 }, {});
    await fetchImpl("/api/style-edit", post({ src: TWO, n: 1 }));
    const second = fetchImpl("/api/style-edit", post({ src: TWO, n: 2 }));
    old.closed = true;
    await second;
    expect(sent).toHaveLength(2);
  }, 2000);

  it("a page whose sources are found at run time: a location is proven before its first request, not after a refusal", async () => {
    const win = {
      postMessage: (m: { src: string }) => queueMicrotask(() => noteFrameMessage(select(m.src, R1))),
    };
    const real = document.querySelectorAll.bind(document);
    (document as unknown as { querySelectorAll: unknown }).querySelectorAll = () => [{ contentWindow: win }];
    const seen: (string | null)[] = [];
    try {
      noteFrameMessage({ type: "inspa:source", version: 1, source: "runtime" });
      await withSelection(async (_input: RequestInfo | URL, i?: RequestInit) => {
        seen.push(new Headers(i?.headers).get(SELECTION_TOKENS_HEADER));
        return json(200, { ok: true });
      })(`/api/text?src=${encodeURIComponent(THREE)}`);
    } finally {
      (document as unknown as { querySelectorAll: unknown }).querySelectorAll = real;
    }
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain(R1);
  });

  it("a typed text goes at once: where its words are written is no element, so no page is asked to prove it", async () => {
    const asked: string[] = [];
    const win = {
      postMessage: (m: { src: string }) => (asked.push(m.src), queueMicrotask(() => m.src === THREE && noteFrameMessage(select(THREE, R1)))),
    };
    const real = document.querySelectorAll.bind(document);
    (document as unknown as { querySelectorAll: unknown }).querySelectorAll = () => [{ contentWindow: win }];
    try {
      noteFrameMessage({ type: "inspa:source", version: 1, source: "runtime" });
      noteTextAt("src/Page.tsx:9:20");
      const send = withSelection(async () => json(200, { ok: true }));
      const from = Date.now();
      await send(`/api/usages?src=${encodeURIComponent("src/Page.tsx:9:20")}`);
      await send("/api/text-edit", { method: "POST", body: JSON.stringify({ src: THREE, text: "Bills", at: "src/Page.tsx:9:20" }) });
      expect(Date.now() - from).toBeLessThan(1000);
    } finally {
      (document as unknown as { querySelectorAll: unknown }).querySelectorAll = real;
    }
    expect(asked).toEqual([THREE]);
  });
});

describe("a pick without the build plugin: only what was picked is selected in the page", () => {
  const SITE = "src/main.tsx:8:5";
  const OUTER = "src/App.tsx:14:5";
  /** A page that selects what it is asked for, unless it is asked with `keep`: then it only proves it. */
  const withPage = async (run: (page: { selected: string[]; kept: string[] }) => Promise<void>) => {
    const page = { selected: [] as string[], kept: [] as string[] };
    const postMessage = (m: { src: string; keep?: boolean }) => {
      (m.keep ? page.kept : page.selected).push(m.src);
      queueMicrotask(() =>
        noteFrameMessage(
          m.keep
            ? { type: "inspa:location-proof", version: 1, src: m.src, tokens: { [m.src]: token(m.src, R1) } }
            : select(m.src === SITE ? OUTER : m.src, R1, m.src === SITE ? { tokens: { [OUTER]: token(OUTER, R1), [SITE]: token(SITE, R1) } } : {}),
        ),
      );
    };
    const real = document.querySelectorAll.bind(document);
    (document as unknown as { querySelectorAll: unknown }).querySelectorAll = () => [{ contentWindow: { postMessage } }];
    try {
      await run(page);
    } finally {
      (document as unknown as { querySelectorAll: unknown }).querySelectorAll = real;
    }
  };
  const bodies: string[] = [];
  const ask = (body: unknown) =>
    withSelection((async (_i: unknown, init?: { body?: string }) => {
      bodies.push(init?.body ?? "");
      return json(200, { ok: true });
    }) as unknown as typeof fetch)("/api/instance", { method: "POST", body: JSON.stringify(body) });

  it("the place its component is used is proven without being selected, and both tokens go", async () => {
    await withPage(async (page) => {
      noteFrameMessage({ type: "inspa:ready", version: 1, source: "runtime" });
      notePicked(THREE);
      await ask({ src: THREE, sites: [SITE] });
      expect(page).toEqual({ selected: [THREE], kept: [SITE] });
      expect(JSON.parse(bodies.at(-1)!)).toEqual({ src: token(THREE, R1), sites: [token(SITE, R1)] });
      // The page runs another text of each file: both tokens are the new ones.
      noteFrameMessage({ type: "inspa:selection-proof", version: 1, element: describeElement(THREE, R2), extras: [] });
      noteFrameMessage({ type: "inspa:location-proof", version: 1, src: SITE, tokens: { [SITE]: token(SITE, R2) } });
      expect([tokenFor(THREE), tokenFor(SITE)]).toEqual([token(THREE, R2), token(SITE, R2)]);
    });
  });

  it("a place proven around one pick is selected once it is picked itself", async () => {
    await withPage(async (page) => {
      noteFrameMessage({ type: "inspa:ready", version: 1, source: "runtime" });
      notePicked(THREE);
      await ask({ src: THREE, also: [TWO] });
      expect(page).toEqual({ selected: [THREE], kept: [TWO] });
      notePicked(TWO);
      await ask({ src: TWO });
      expect(page).toEqual({ selected: [THREE, TWO], kept: [TWO] });
    });
  });

  it("a proof no request waits for is only taken from the frame the selection is in", async () => {
    await withPage(async () => {
      const [frame, other] = [{}, {}];
      const proof = (rev: string) => ({ type: "inspa:location-proof", version: 1, src: SITE, tokens: { [SITE]: token(SITE, rev) } });
      noteFrameMessage({ type: "inspa:ready", version: 1, source: "runtime" }, frame);
      notePicked(THREE);
      noteFrameMessage(select(THREE, R1), frame);
      await ask({ src: THREE, sites: [SITE] });
      expect(tokenFor(SITE)).toBe(token(SITE, R1));
      noteFrameMessage(proof(R2), other);
      expect(tokenFor(SITE)).toBe(token(SITE, R1));
      noteFrameMessage(proof(R2), frame);
      expect(tokenFor(SITE)).toBe(token(SITE, R2));
    });
  });

  describe("a place an edit gave to another element", () => {
    /** The element picked at THREE is used at SITE; an edit of SITE's file is written, and the page never proves SITE again. */
    const moved = async (run: (page: { kept: string[] }, send: typeof fetch, sent: string[]) => Promise<void>) =>
      withPage(async (page) => {
        const sent: string[] = [];
        const server = async (input: unknown, init?: { body?: string }) => {
          const all = `${decodeURIComponent(String(input))} ${init?.body ?? ""}`;
          sent.push(all);
          return all.includes(SITE) && !all.includes(`${SITE}#`) ? json(409, NO_TOKEN) : json(200, { ok: true, files: ["src/main.tsx"] });
        };
        const send = withSelection(server as unknown as typeof fetch, 20, 20);
        noteFrameMessage({ type: "inspa:ready", version: 1, source: "runtime" });
        notePicked(THREE);
        noteFrameMessage(select(THREE, R1));
        await run(page, send, sent);
      });
    const remove = (send: typeof fetch) => send("/api/structure", { method: "POST", body: JSON.stringify({ op: "delete", srcs: [SITE] }) });

    it("is refused to an edit made before it, whether or not a read of it came first, and the page isn't asked", async () => {
      for (const reads of [false, true]) {
        resetSelection();
        await moved(async (page, send) => {
          expect((await remove(send)).status).toBe(200);
          expect(page.kept).toEqual([SITE]);
          if (reads) expect((await send(`/api/usages?src=${encodeURIComponent(SITE)}`)).status).toBe(409);
          expect((await remove(send)).status).toBe(409);
          expect(page.kept).toEqual([SITE]);
        });
      }
    });

    it("is proven for what is picked there next", async () => {
      await moved(async (page, send) => {
        await remove(send);
        expect((await remove(send)).status).toBe(409);
        notePicked(THREE); // the same component, used at another place
        expect((await remove(send)).status).toBe(200);
        expect(page.kept).toEqual([SITE, SITE]);
      });
    });

    it("is still refused after that pick to an edit made before it, until that edit is over", async () => {
      await moved(async (_page, send) => {
        await remove(send);
        let over = () => {};
        noteHandEdit(new Promise<void>((done) => (over = done)));
        notePicked(THREE);
        expect((await remove(send)).status).toBe(409);
        over();
        await Promise.resolve();
        expect((await remove(send)).status).toBe(200);
      });
    });

    it("is told to the editor once, and nothing being picked then does not let the page be asked", async () => {
      await moved(async (page, send) => {
        const told: string[] = [];
        const off = onPlaceLost((src) => (told.push(src), notePicked(null)));
        await remove(send);
        // Two at once: the one that waits is refused too, though the editor hears of it while it does.
        expect((await Promise.all([remove(send), send(`/api/usages?src=${encodeURIComponent(SITE)}`)])).map((r) => r.status)).toEqual([409, 409]);
        expect((await remove(send)).status).toBe(409);
        expect(page.kept).toEqual([SITE]);
        expect(told).toEqual([SITE]);
        off();
      });
    });

    it("is not told when something was picked after the edit", async () => {
      await moved(async (_page, send) => {
        const told: string[] = [];
        const off = onPlaceLost((src) => told.push(src));
        await remove(send);
        notePicked(THREE);
        expect((await remove(send)).status).toBe(200);
        expect(told).toEqual([]);
        off();
      });
    });

    it("an edit whose place the page proves again goes", async () => {
      await moved(async (_page, send, sent) => {
        await remove(send);
        noteFrameMessage({ type: "inspa:location-proof", version: 1, src: SITE, tokens: { [SITE]: token(SITE, R2) } });
        expect((await remove(send)).status).toBe(200);
        expect(sent.at(-1)).toContain(token(SITE, R2));
      });
    });
  });

  describe("a delete of the picked element", () => {
    const ABOVE = `${FILE}:2:3`;
    /** TWO was picked and is deleted; THREE, below it, moves. The page answers whatever it is asked, and waits are as long as they are. */
    const deleted = async (run: (page: { selected: string[]; kept: string[] }, send: typeof fetch, sent: string[]) => Promise<void>) =>
      withPage(async (page) => {
        const sent: string[] = [];
        const server = async (input: unknown, init?: { body?: string }) => {
          const body = init?.body ?? "";
          sent.push(body);
          if (/:\d+:\d+"/.test(body)) return json(409, NO_TOKEN);
          return json(200, { ok: true, files: [FILE], ...(String(input) === "/api/structure" ? { op: "delete" } : {}) });
        };
        const send = withSelection(server as unknown as typeof fetch);
        noteFrameMessage({ type: "inspa:ready", version: 1, source: "runtime" });
        notePicked(TWO);
        noteFrameMessage(select(TWO, R1));
        await run(page, send, sent);
      });
    const remove = (send: typeof fetch, src = TWO) => send("/api/structure", { method: "POST", body: JSON.stringify({ op: "delete", srcs: [src] }) });
    const style = (send: typeof fetch, src: string) => send("/api/style-edit", { method: "POST", body: JSON.stringify({ src }) });

    it("its place is refused at once until something is picked, and then goes at once", async () => {
      await deleted(async (page, send) => {
        await remove(send);
        notePicked(null);
        expect((await style(send, TWO)).status).toBe(409);
        // The page found its selection again there: that is the next element.
        noteFrameMessage(select(TWO, R2, { restored: "kept" }));
        expect((await style(send, TWO)).status).toBe(409);
        expect(page.selected).toEqual([]);
        notePicked(TWO);
        expect((await style(send, TWO)).status).toBe(200);
        expect(page.selected).toEqual([TWO]);
      });
    }, 2000);

    it("an edit of an element below it, made before the delete was written, is refused; one above it goes", async () => {
      await deleted(async (page, send) => {
        let over = () => {};
        const removing = remove(send);
        noteHandEdit(new Promise<void>((done) => (over = done)));
        const [below, above] = [style(send, THREE), style(send, ABOVE)];
        await removing;
        notePicked(null);
        expect((await below).status).toBe(409);
        expect((await above).status).toBe(200);
        expect([...page.selected, ...page.kept]).toEqual([ABOVE]);
        over();
        await Promise.resolve();
        notePicked(THREE);
        expect((await style(send, THREE)).status).toBe(200);
      });
    }, 2000);

    it("one picked below while it was being written is refused until it is picked again", async () => {
      await deleted(async (page, send) => {
        const removing = remove(send);
        notePicked(THREE);
        await removing;
        expect((await style(send, THREE)).status).toBe(409);
        expect(page.selected).toEqual([]);
        notePicked(THREE);
        expect((await style(send, THREE)).status).toBe(200);
      });
    }, 2000);

    describe("one picked below while it was being written, that the editor followed to its new place", () => {
      /** FOUR is at THREE's place once TWO is gone. */
      const FOUR = `${FILE}:9:7`;
      const follow = (told = true) => {
        noteFoundAgain(THREE, [THREE]);
        if (told) noteFollowed([THREE]);
      };

      it("is edited at once there, and nothing else is", async () => {
        await deleted(async (page, send) => {
          const removing = remove(send);
          notePicked(FOUR);
          await removing;
          follow();
          expect((await style(send, THREE)).status).toBe(200);
          expect(page.selected).toEqual([THREE]);
          // Where it was before is another element's.
          expect((await style(send, FOUR)).status).toBe(409);
          expect((await style(send, TWO)).status).toBe(409);
        });
      }, 2000);

      it("isn't known there until the delete is written, when the page draws that first", async () => {
        await deleted(async (_page, send) => {
          const removing = remove(send);
          notePicked(FOUR);
          follow(false);
          await removing;
          expect((await style(send, THREE)).status).toBe(409);
          noteFollowed([THREE]);
          expect((await style(send, THREE)).status).toBe(200);
        });
      }, 2000);

      it("doesn't let an edit through that was made before, for what was at either place then", async () => {
        await deleted(async (page, send) => {
          let over = () => {};
          const removing = remove(send);
          noteHandEdit(new Promise<void>((done) => (over = done)));
          notePicked(FOUR);
          const early = [style(send, FOUR), style(send, THREE)];
          await removing;
          follow();
          expect((await Promise.all(early)).map((r) => r.status)).toEqual([409, 409]);
          expect([...page.selected, ...page.kept]).toEqual([]);
          over();
          await Promise.resolve();
          expect((await style(send, FOUR)).status).toBe(409);
          expect((await style(send, THREE)).status).toBe(200);
        });
      }, 2000);

      it("stays known when a later edit moves it on", async () => {
        await deleted(async (_page, send) => {
          const removing = remove(send);
          notePicked(FOUR);
          await removing;
          follow();
          noteFoundAgain(`${FILE}:12:7`, [`${FILE}:12:7`]);
          expect((await style(send, `${FILE}:12:7`)).status).toBe(200);
          expect((await style(send, THREE)).status).toBe(409);
        });
      }, 2000);
    });

    it("being found again at the same place is no pick", async () => {
      await deleted(async (_page, send) => {
        const removing = remove(send);
        notePicked(THREE);
        await removing;
        noteFoundAgain(THREE, [THREE]);
        expect((await style(send, THREE)).status).toBe(409);
      });
    }, 2000);

    it("one picked above waits for the page's proof, as after any edit", async () => {
      await deleted(async (_page, send, sent) => {
        notePicked(ABOVE);
        noteFrameMessage(select(ABOVE, R1, { tokens: { [ABOVE]: token(ABOVE, R1), [TWO]: token(TWO, R1) } }));
        await remove(send);
        expect([tokenFor(ABOVE), tokenFor(TWO)]).toEqual([token(ABOVE, R1), undefined]);
        const edit = style(send, ABOVE);
        noteFrameMessage({ type: "inspa:selection-proof", version: 1, element: describeElement(ABOVE, R2), extras: [] });
        expect((await edit).status).toBe(200);
        expect(sent.at(-1)).toContain(token(ABOVE, R2));
      });
    }, 2000);

    it("with nothing picked, a place read from the page now goes, such as the page itself to paste on", async () => {
      await deleted(async (_page, send) => {
        await remove(send);
        notePicked(null);
        expect((await send("/api/paste", { method: "POST", body: JSON.stringify({ target: `${FILE}:30:5` }) })).status).toBe(200);
        // That lets nobody at the deleted one's place.
        expect((await style(send, TWO)).status).toBe(409);
      });
    }, 2000);
  });

  it("a proof nobody asked for is not taken", () => {
    noteFrameMessage(select(THREE, R1));
    noteFrameMessage({ type: "inspa:location-proof", version: 1, src: SITE, tokens: { [SITE]: token(SITE, R1) } });
    expect(tokenFor(SITE)).toBeUndefined();
  });
});
