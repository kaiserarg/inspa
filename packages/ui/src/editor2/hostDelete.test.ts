// Delete pressed again before the page drew the first one: where the picked element was written, the next one is now, and
// the page proves that one. Through the client's own requests (`withSelection`), against a stand-in for the server.
import { createDocStore, type OverlayCommands } from "@inspa/editor";
import { afterEach, expect, it } from "vitest";
import { createApi } from "../api/client.js";
import { noteFrameMessage, resetSelection } from "../api/source-rev.js";
import { withEdits } from "./hostEdits.js";
import { createHostSelection } from "./hostSelection.js";

const FILE = "src/Home.tsx";
const ONE = `${FILE}:6:7`;
const TWO = `${FILE}:7:7`;
const FOUR = `${FILE}:9:7`;
const MARK = "aaaaaaaaaaaaaaaa";
/** The tokens the page gives for `src` with the file's `text`-th text. Twins, so the mark is the same. */
const proof = (src: string, text: number) => ({ src, tokens: { [src]: `${src}#${String(text).repeat(16)}.${MARK}` } });
const select = (src: string, text: number) => noteFrameMessage({ type: "inspa:select", version: 1, ...proof(src, text) });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const tick = () => new Promise((r) => setTimeout(r, 20));

afterEach(() => resetSelection());

/** The commands, and what the server was asked to write. `slow`: the lookup of how far an edit reaches waits for it. */
function setup(slow?: { wait: Promise<void> }) {
  const wrote: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (!url.includes("/api/structure")) {
      await slow?.wait;
      return json({ component: null });
    }
    await tick();
    const { op, srcs } = JSON.parse(String(init?.body)) as { op: string; srcs: string[] };
    wrote.push(`${op} ${srcs[0]!.split("#")[0]}`);
    return json({ ok: true, op, file: FILE, files: [FILE], message: op });
  }) as unknown as typeof fetch;
  const cmds = withEdits(createApi("", fetchImpl), createDocStore(), {} as OverlayCommands);
  return { wrote, structure: cmds.structure! };
}

it("a second Delete of the same place is refused, also when the page has proven the next element there", async () => {
  const { wrote, structure } = setup();
  select(TWO, 1);
  const first = structure("f", "delete", [TWO]);
  const second = structure("f", "delete", [TWO]).catch((e: Error) => e.message);
  await first;
  select(TWO, 2);
  expect(await second).toBe("The page has just changed. Click the element again.");
  expect(wrote).toEqual([`delete ${TWO}`]);
});

it("so is one of an element below it, whose line is another one's by then", async () => {
  const { wrote, structure } = setup();
  select(TWO, 1);
  const first = structure("f", "delete", [TWO]);
  const second = structure("f", "duplicate", [FOUR]).catch((e: Error) => e.message);
  await first;
  select(FOUR, 2);
  expect(await second).toMatch(/has just changed/);
  expect(wrote).toEqual([`delete ${TWO}`]);
});

it("so is one made on the page as it was before a delete that is written", async () => {
  const slow = { wait: Promise.resolve() };
  const { wrote, structure } = setup(slow);
  select(TWO, 1);
  await structure("f", "delete", [TWO]);
  let go = () => {};
  slow.wait = new Promise((r) => (go = r));
  select(FOUR, 1);
  const second = structure("f", "delete", [FOUR]).catch((e: Error) => e.message);
  await tick();
  select(FOUR, 2);
  go();
  expect(await second).toMatch(/has just changed/);
  expect(wrote).toEqual([`delete ${TWO}`]);
});

it("one of an element above it goes: a delete moves nothing there", async () => {
  const { wrote, structure } = setup();
  select(TWO, 1);
  await Promise.all([structure("f", "delete", [TWO]), structure("f", "duplicate", [ONE])]);
  expect(wrote).toEqual([`delete ${TWO}`, `duplicate ${ONE}`]);
});

it("an element picked at the same place once the page has changed goes at once, and quick duplicates all do", async () => {
  const { wrote, structure } = setup();
  select(TWO, 1);
  await structure("f", "delete", [TWO]);
  select(TWO, 2);
  await structure("f", "delete", [TWO]);
  select(TWO, 3);
  await Promise.all([structure("f", "duplicate", [TWO]), structure("f", "duplicate", [TWO])].map((p, i) => (i ? p : p.then(() => select(TWO, 4)))));
  expect(wrote).toEqual([`delete ${TWO}`, `delete ${TWO}`, `duplicate ${TWO}`, `duplicate ${TWO}`]);
});

it("an element followed to its new place is deleted there, and a Delete pressed for its old one isn't", async () => {
  const { wrote, structure } = setup();
  const host = createHostSelection(createDocStore(), (async () => json({})) as unknown as typeof fetch);
  const at = (src: string) => [{ frameId: "f", src, nth: 0 }] as unknown as Parameters<typeof host.selected>[0];
  const THREE = `${FILE}:8:7`;
  select(TWO, 1);
  const first = structure("f", "delete", [TWO]);
  host.selected(at(FOUR));
  const early = structure("f", "delete", [FOUR]).catch((e: Error) => e.message);
  await first;
  host.selected(at(THREE), false);
  host.followed(at(THREE));
  select(THREE, 2);
  expect(await early).toMatch(/has just changed/);
  await structure("f", "delete", [THREE]);
  expect(wrote).toEqual([`delete ${TWO}`, `delete ${THREE}`]);
});
