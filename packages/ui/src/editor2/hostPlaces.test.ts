// Edits made while a delete above is being written, in an app with the build plugin: its pages are asked for no tokens,
// so the client's own requests go with plain places, which this stand-in takes as the server does.
import { createDocStore, type DesignWrite, type OverlayCommands } from "@inspa/editor";
import { afterEach, describe, expect, it } from "vitest";
import { createApi } from "../api/client.js";
import { resetSelection } from "../api/source-rev.js";
import { withEdits } from "./hostEdits.js";
import { writeDesign, writeDesigns } from "./hostInspector.js";

const FILE = "src/Home.tsx";
const at = (line: number, file = FILE) => `${file}:${line}:7`;
const style = (src: string, more: Partial<DesignWrite> = {}): DesignWrite => ({ src, changes: [{ prop: "color", value: "red", from: "" }], ...more });

afterEach(() => resetSelection());

function setup() {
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
    return json({ ok: true, op, file: FILE, files: [FILE], message: "Done", refused: [] });
  }) as unknown as typeof fetch;
  const api = createApi("", fetchImpl);
  const { structure, reorder } = withEdits(api, createDocStore(), {} as OverlayCommands);
  return { api, wrote, writing, remove: () => structure!("f", "delete", [at(7)]), reorder: reorder! };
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
