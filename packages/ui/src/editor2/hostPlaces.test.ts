// Edits made while another one above is being written, in an app with the build plugin: its pages are asked for no tokens,
// so the client's own requests go with plain places, which this stand-in takes as the server does.
import { createDocStore, type DesignWrite, type ElementClip, type OverlayCommands } from "@inspa/editor";
import { afterEach, describe, expect, it } from "vitest";
import { createApi } from "../api/client.js";
import { resetSelection } from "../api/source-rev.js";
import { withEdits } from "./hostEdits.js";
import { writeDesign, writeDesigns } from "./hostInspector.js";

const FILE = "src/Home.tsx";
const at = (line: number, file = FILE) => `${file}:${line}:7`;
const style = (src: string, more: Partial<DesignWrite> = {}): DesignWrite => ({ src, changes: [{ prop: "color", value: "red", from: "" }], ...more });

afterEach(() => resetSelection());

/** `first`: what the server says of the first write, beside the file. */
function setup(first: object = {}) {
  const wrote: string[] = [];
  let asked = () => {};
  /** The server has been asked for the first write. */
  const writing = new Promise<void>((r) => (asked = r));
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    const path = new URL(url, "http://x").pathname;
    if (init?.method !== "POST") return json({ component: null });
    asked();
    await new Promise((r) => setTimeout(r, 20));
    wrote.push(path);
    const { op } = JSON.parse(String(init.body)) as { op?: string };
    return json({ ok: true, op, file: FILE, files: [FILE], message: "Done", refused: [], ...(wrote.length === 1 ? first : {}) });
  }) as unknown as typeof fetch;
  const api = createApi("", fetchImpl);
  const { structure, reorder, paste } = withEdits(api, createDocStore(), {} as OverlayCommands);
  return { api, wrote, writing, remove: () => structure!("f", "delete", [at(7)]), structure: structure!, reorder: reorder!, paste: paste! };
}
type Setup = ReturnType<typeof setup>;

const component = { appliesTo: "component", sites: [at(9), at(2)] } as const;
const EDITS: [string, string, (s: Setup) => Promise<unknown>, moved: boolean][] = [
  ["a move below it", "/api/move", (s) => s.reorder("f", at(8), at(9), "after"), true],
  ["a move onto its place", "/api/move", (s) => s.reorder("f", at(6), at(7), "after"), true],
  ["a move above it", "/api/move", (s) => s.reorder("f", at(5), at(6), "after"), false],
  ["a style below it", "/api/style-edit", (s) => writeDesign(s.api, null, style(at(8))), true],
  ["a style above it", "/api/style-edit", (s) => writeDesign(s.api, null, style(at(6))), false],
  ["a style in another file", "/api/style-edit", (s) => writeDesign(s.api, null, style(at(8, "src/Card.tsx"))), false],
  ["classes below it", "/api/tailwind-edit", (s) => writeDesign(s.api, "tailwind", style(at(8))), true],
  [
    "one use below it",
    "/api/style-edit",
    (s) => writeDesign(s.api, null, style(at(3, "src/Card.tsx"), { appliesTo: "one", sites: [at(2, "src/App.tsx"), at(9)] })),
    true,
  ],
  ["a component whose picked use is below it", "/api/style-edit", (s) => writeDesign(s.api, null, style(at(3, "src/Card.tsx"), component)), true],
  ["a style of several, one below it", "/api/hand-edits", (s) => writeDesigns(s.api, null, [style(at(6)), style(at(8))]), true],
];

describe("while a delete is being written", () => {
  it.each(EDITS)("%s", async (_, path, edit, moved) => {
    const s = setup();
    const first = s.remove();
    await s.writing;
    const second = edit(s).then(
      () => "written",
      (e: Error) => e.message,
    );
    await first;
    expect(await second).toBe(moved ? "The page has just changed. Click the element again." : "written");
    expect(s.wrote).toEqual(["/api/structure", ...(moved ? [] : [path])]);
  });

  it.each(EDITS)("made once it is written, %s goes", async (_, path, edit) => {
    const s = setup();
    await s.remove();
    await edit(s);
    expect(s.wrote).toEqual(["/api/structure", path]);
  });
});

const clip = { items: [] } as unknown as ElementClip;
const diff = (...lines: string[]) => ({ diffs: [{ file: FILE, diff: lines.join("\n") }] });
/** An import added at the top, and a row put after the one on line 6. */
const WITH_IMPORT = diff("@@ -1,2 +1,3 @@", " import a", "+import b", " ", "@@ -6,2 +7,3 @@", "   One", "+  New", "   Two");
/** The element on line 7 gets a second line. */
const LONGER = diff("@@ -6,3 +6,4 @@", "       <p>One</p>", "-      <p>Two</p>", "+      <p", '+        className="a">Two</p>', "       <p>Three</p>");
const SAME_LINES = diff("@@ -6,3 +6,3 @@", "       <p>One</p>", "-      <p>Two</p>", '+      <p className="a">Two</p>', "       <p>Three</p>");

const duplicate = (s: Setup) => s.structure("f", "duplicate", [at(7)]);
const restyle = (s: Setup) => writeDesign(s.api, null, style(at(7)));
/** What is written first, what the server says of it, the line of the element restyled meanwhile, and whether that one moved. */
const FIRST: [string, (s: Setup) => Promise<unknown>, object, line: number, moved: boolean][] = [
  ["a duplicate above it", duplicate, { srcs: [at(8)] }, 8, true],
  ["a duplicate above it, of an element with several lines", duplicate, { srcs: [at(10)] }, 10, true],
  ["a duplicate of it", duplicate, { srcs: [at(8)] }, 7, false],
  ["a duplicate below it", duplicate, { srcs: [at(8)] }, 6, false],
  ["a duplicate in another file", duplicate, { srcs: [at(8, "src/Card.tsx")] }, 8, false],
  ["a move of it", (s) => s.reorder("f", at(7), at(8), "after"), { from: at(7), src: at(8) }, 7, true],
  ["a move from above it to below it", (s) => s.reorder("f", at(6), at(9), "after"), { from: at(6), src: at(9) }, 7, true],
  ["a move from below it to above it", (s) => s.reorder("f", at(9), at(6), "before"), { from: at(9), src: at(6) }, 7, true],
  ["a move below it", (s) => s.reorder("f", at(8), at(9), "after"), { from: at(8), src: at(9) }, 7, false],
  ["a paste above it", (s) => s.paste("f", at(6), clip, {}), { srcs: [at(7)] }, 7, true],
  ["a paste below it", (s) => s.paste("f", at(8), clip, {}), { srcs: [at(9)] }, 7, false],
  ["a paste below it that adds an import", (s) => s.paste("f", at(6), clip, {}), { srcs: [at(8)], ...WITH_IMPORT }, 5, true],
  ["a style above it that adds a line", restyle, LONGER, 8, true],
  ["a style of it that adds a line", restyle, LONGER, 7, false],
  ["a style above it that adds none", restyle, SAME_LINES, 8, false],
  ["a style in a file too long to compare", restyle, { diffs: [{ file: FILE, diff: "", truncated: true }] }, 8, true],
];

describe("an element is restyled while another edit is being written", () => {
  it.each(FIRST)("%s", async (_, edit, answer, line, moved) => {
    const s = setup(answer);
    const first = edit(s);
    await s.writing;
    const second = writeDesign(s.api, null, style(at(line))).then(
      () => "written",
      (e: Error) => e.message,
    );
    await first;
    expect(await second).toBe(moved ? "The page has just changed. Click the element again." : "written");
    expect(s.wrote).toHaveLength(moved ? 1 : 2);
  });

  it.each(FIRST)("once it is written, after %s", async (_, edit, answer, line) => {
    const s = setup(answer);
    await edit(s);
    await writeDesign(s.api, null, style(at(line)));
    expect(s.wrote).toHaveLength(2);
  });
});

it("an element moved while a duplicate above is being written moves no other one", async () => {
  const s = setup({ srcs: [at(7)] });
  const first = s.structure("f", "duplicate", [at(6)]);
  await s.writing;
  const second = s.reorder("f", at(7), at(8), "after").catch((e: Error) => e.message);
  await first;
  expect(await second).toBe("The page has just changed. Click the element again.");
  expect(s.wrote).toEqual(["/api/structure"]);
});

it("quick duplicates of one element are all written", async () => {
  const s = setup({ srcs: [at(8)] });
  await Promise.all([duplicate(s), duplicate(s), duplicate(s)]);
  expect(s.wrote).toHaveLength(3);
});
