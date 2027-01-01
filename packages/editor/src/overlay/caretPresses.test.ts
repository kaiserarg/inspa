// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { caretPresses } from "./caretPresses.js";

let stop: () => void;
let clock: number;
const send = vi.fn();
const away = vi.fn();
const canvas = vi.fn();
const $ = (s: string) => document.querySelector<HTMLElement>(s)!;

beforeEach(() => {
  vi.clearAllMocks();
  clock = 10_000;
  document.body.innerHTML = `<div id="root"><div class="ed-frame"></div><div data-testid="editor-selbar"><button></button></div></div><aside></aside>`;
  for (const type of ["pointerdown", "mousedown", "click"]) $("#root").addEventListener(type, canvas);
  stop = caretPresses({
    root: $("#root"),
    box: () => ({ left: 100, top: 100, right: 200, bottom: 120 }),
    point: (e) => ({ x: e.clientX - 100, y: e.clientY - 100 }),
    send,
    away,
  });
});
afterEach(() => stop());

function fire(type: string, x: number, y: number, on = ".ed-frame", init: MouseEventInit = {}) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, ...init });
  Object.defineProperty(e, "timeStamp", { value: clock });
  $(on).dispatchEvent(e);
  return e;
}
function click(x: number, y: number, on?: string, init?: MouseEventInit) {
  const down = [fire("pointerdown", x, y, on, init), fire("mousedown", x, y, on, init)];
  for (const type of ["pointerup", "mouseup", "click"]) fire(type, x, y, on, init);
  return down[1]!;
}

it("a click on the text moves the caret, and the canvas never sees it", () => {
  expect(click(130, 110).defaultPrevented).toBe(true); // or the page would lose the keyboard
  clock += 1000;
  click(150, 110, undefined, { shiftKey: true });
  expect(send.mock.calls).toEqual([[{ x: 30, y: 10 }], [{ x: 50, y: 10, extend: true }]]);
  expect(canvas).not.toHaveBeenCalled();
  expect(away).not.toHaveBeenCalled();
});

it("quick presses on one spot take the word, then all; the first one after the text opens never does", () => {
  for (let i = 0; i < 3; i++, clock += 100) click(130, 110);
  click(180, 110); // another spot
  expect(send.mock.calls.map(([p]) => p.unit)).toEqual([undefined, "word", "all", undefined]);
});

it("a drag selects up to the pointer, also when it ends off the text", () => {
  fire("pointerdown", 130, 110);
  fire("pointermove", 131, 110); // a shaky click
  fire("pointermove", 180, 160);
  fire("pointerup", 180, 160);
  fire("click", 180, 160);
  expect(send.mock.calls).toEqual([[{ x: 30, y: 10 }], [{ x: 80, y: 60, extend: true }]]);
  expect(canvas).not.toHaveBeenCalled();
});

it("a press elsewhere on the canvas or on a side panel ends the edit and does what it always does; the selection bar's does not end it", () => {
  click(130, 300);
  expect(away).toHaveBeenCalledOnce();
  expect(canvas).toHaveBeenCalledTimes(3);
  click(130, 300, "button");
  expect(away).toHaveBeenCalledOnce();
  expect(click(900, 300, "aside").defaultPrevented).toBe(false);
  expect(away).toHaveBeenCalledTimes(2);
  expect(send).not.toHaveBeenCalled();
});
