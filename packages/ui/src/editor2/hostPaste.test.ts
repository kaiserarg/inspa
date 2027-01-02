// A paste made while a delete further up is being written, in an app with the build plugin: the page gives no proof of
// what is at a place, so the server would paste beside whatever has moved there.
import { createDocStore, type ElementClip, type OverlayCommands } from "@inspa/editor";
import { afterEach, expect, it } from "vitest";
import { createApi } from "../api/client.js";
import { resetSelection } from "../api/source-rev.js";
import { withEdits } from "./hostEdits.js";

const FILE = "src/Home.tsx";
const FOUR = `${FILE}:9:7`;
const FIVE = `${FILE}:10:7`;
const SIX = `${FILE}:11:7`;
const CLIP = {} as ElementClip;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const tick = () => new Promise((r) => setTimeout(r, 20));

afterEach(() => resetSelection());

/** The commands, and what the server was asked to write. */
function setup() {
  const wrote: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const op = /\/api\/(structure|paste)$/.exec(url)?.[1];
    if (!op) return json({ component: null });
    await tick();
    const { srcs, target } = JSON.parse(String(init?.body)) as { srcs?: string[]; target?: string };
    wrote.push(op === "paste" ? `paste ${target}` : `delete ${srcs![0]}`);
    return json({ ok: true, op: op === "paste" ? "paste" : "delete", file: FILE, files: [FILE], message: op, srcs: [target] });
  }) as unknown as typeof fetch;
  const cmds = withEdits(createApi("", fetchImpl), createDocStore(), {} as OverlayCommands);
  return { wrote, structure: cmds.structure!, paste: cmds.paste! };
}

it("is refused beside an element below the deleted one, whose line is another one's by then", async () => {
  const { wrote, structure, paste } = setup();
  const gone = structure("f", "delete", [FIVE]);
  const pasted = paste("f", SIX, CLIP, {}).catch((e: Error) => e.message);
  await gone;
  expect(await pasted).toBe("The page has just changed. Click the element again.");
  expect(wrote).toEqual([`delete ${FIVE}`]);
});

it("so is one that still asks the page about its target when the delete is written", async () => {
  const { wrote, structure, paste } = setup();
  let tell = (_: object) => {};
  const gone = structure("f", "delete", [FIVE]);
  const pasted = paste("f", SIX, CLIP, new Promise((r) => (tell = r))).catch((e: Error) => e.message);
  await gone;
  tell({});
  expect(await pasted).toMatch(/has just changed/);
  expect(wrote).toEqual([`delete ${FIVE}`]);
});

it("goes beside an element above the deleted one, and beside one picked after the delete", async () => {
  const { wrote, structure, paste } = setup();
  await Promise.all([structure("f", "delete", [FIVE]), paste("f", FOUR, CLIP, {})]);
  await paste("f", SIX, CLIP, {});
  expect(wrote).toEqual([`delete ${FIVE}`, `paste ${FOUR}`, `paste ${SIX}`]);
});
