// What is picked through an edit that moves lines, in a real Canvas under jsdom: the page's boxes before and after it,
// with the mark of the code at each place (packages/editor/src/overlay/follow.ts), and a duplicate's answer early or late.
import { act, cleanup, render, screen } from "@testing-library/react";
import {
  createDocStore,
  createSessionStore,
  createViewStore,
  Editor,
  NO_SNAPSHOTS,
  undoRouter,
  type DuplicatedText,
  type Frame,
  type OverlayCommands,
} from "@inspa/editor";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const ORIGIN = "http://localhost:5173";
const FRAME: Frame = { id: "home", name: "Home", route: "/", x: 100, y: 50, w: 640, h: 400, src: `${ORIGIN}/` };
const WORDS = ["One", "Two", "Three", "Four", "Five"];
const at = (words: readonly string[], i: number) => (i < 0 || i >= words.length ? "gone" : `Home.tsx:${i + 4}:7`);

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1440);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(900);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Each row's mark covers the start of the next one, as a short element's does. `marks: false`: the page is still asking. */
const boxes = (words: readonly string[], marks = true) =>
  words.map((w, i) => ({
    src: at(words, i),
    tag: "p",
    x: 0,
    y: i * 40,
    width: 400,
    height: 30,
    ...(marks ? { mark: `${words.join()}.${w}+${words[i + 1] ?? ""}` } : {}),
  }));

function setup() {
  let picked: readonly string[] = [];
  let finish: (texts: DuplicatedText[]) => void = () => undefined;
  const overlay: OverlayCommands = {
    selected: (els) => void (picked = els.map((e) => e.src)),
    structure: (_f, _op, _srcs, wrote) =>
      new Promise((done) => {
        finish = (texts) => (wrote?.(texts), done("Duplicated"));
      }),
  };
  const view = createViewStore({ tool: "edit", reducedMotion: true, placed: true, camera: { x: 0, y: 0, zoom: 1 } });
  const doc = createDocStore({ frames: [FRAME], loaded: true });
  render(<Editor session={createSessionStore()} doc={doc} view={view} snapshots={NO_SNAPSHOTS} overlay={overlay} />);
  const win = document.querySelector<HTMLIFrameElement>('[data-frame="home"] iframe')!.contentWindow!;
  let now: ReturnType<typeof boxes> = [];
  const say = (data: object) => window.dispatchEvent(new MessageEvent("message", { data: { version: 1, ...data }, origin: ORIGIN, source: win }));
  const send = (requestId: string) => say({ type: "inspa:boxes", requestId, scrollX: 0, scrollY: 0, width: 640, height: 400, boxes: now });
  vi.spyOn(win, "postMessage").mockImplementation((m: { type?: string; requestId?: string }) => {
    if (m.type === "inspa:get-boxes") setTimeout(() => act(() => send(m.requestId!)), 0);
  });
  const wait = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
  const draw = async (words: readonly string[], marks = true) => {
    now = boxes(words, marks);
    act(() => send(""));
    await wait();
  };
  const press = async (i: number, more = false) => {
    const body = document.querySelector('[data-frame="home"] .ed-frame')!;
    for (const type of ["pointerdown", "pointerup"])
      act(() => void body.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: 300, clientY: 50 + i * 40 + 15, shiftKey: more })));
    await wait();
  };
  return {
    say: (data: object) => act(() => void say(data)),
    draw,
    press,
    wait,
    picked: () => picked,
    duplicate: () => act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "d", ctrlKey: true, bubbles: true }))),
    answer: async (texts: DuplicatedText[]) => {
      await act(async () => finish(texts));
      await wait();
    },
  };
}

/** The words with the rows at `which` duplicated, and what the host says of it. */
function duplicated(words: readonly string[], which: readonly number[]) {
  const after = words.flatMap((w, i) => (which.includes(i) ? [w, w] : [w]));
  const moved = which.map((i, k) => ({ from: at(words, i), to: at(after, i + k), copy: at(after, i + k + 1) }));
  return { after, texts: [{ before: words.join(), after: after.join(), moved }] };
}
const GONE = 700;

async function start(...rows: number[]) {
  const t = setup();
  t.say({ type: "inspa:ready", url: FRAME.src });
  await t.draw(WORDS);
  for (const [k, i] of rows.entries()) await t.press(i, k > 0);
  expect(t.picked()).toEqual(rows.map((i) => at(WORDS, i)));
  return t;
}

for (const late of [false, true])
  it(`what is duplicated stays picked, through its undo too, answered ${late ? "after" : "before"} the page draws it`, async () => {
    for (const rows of [[1], [0, 1, 3]]) {
      const t = await start(...rows);
      const { after, texts } = duplicated(WORDS, rows);
      t.duplicate();
      if (!late) await t.answer(texts);
      await t.draw(after);
      await t.wait(GONE);
      if (late) await t.answer(texts);
      expect(t.picked()).toEqual(texts[0]!.moved.map((m) => m.to));
      await t.draw(WORDS);
      await t.wait(GONE);
      expect(t.picked()).toEqual(rows.map((i) => at(WORDS, i)));
      cleanup();
    }
  });

it("after a duplicate, another change that puts something else at its place: never that one", async () => {
  const t = await start(1);
  const { after, texts } = duplicated(WORDS, [1]);
  t.duplicate();
  await t.answer(texts);
  await t.draw(after);
  undoRouter.goesBack();
  const other = ["One", "New", "Two", "Three", "Four", "Five"];
  await t.draw(other);
  await t.wait(GONE);
  expect([[], [at(other, 2)]]).toContainEqual(t.picked());
});

it("one that can't be told from its neighbour is let go, and no later boxes pick the neighbour", async () => {
  const same = ["Same", "Same", "Same", "Same", "End"];
  const t = setup();
  t.say({ type: "inspa:ready", url: FRAME.src });
  await t.draw(same);
  await t.press(1);
  await t.press(4, true);
  const more = ["Same", ...same];
  await t.draw(more);
  await t.wait(GONE);
  expect(t.picked()).toEqual([at(more, 5)]);
  await t.draw(more);
  expect(t.picked()).toEqual([at(more, 5)]);
});

it("while the page is still asking what its files say, nothing else is picked, and then it is found", async () => {
  const t = await start(3);
  const less = ["One", "Three", "Four", "Five"];
  await t.draw(less, false);
  await t.draw(less);
  await t.wait(GONE);
  expect(t.picked()).toEqual([at(less, 2)]);
  expect(screen.getByTestId("editor-selbar-tag")).toBeTruthy();
});
