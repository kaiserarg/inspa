// @vitest-environment happy-dom
// Copy and paste: how an element was drawn, read from React's fibers.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installOverlay, type OverlayHandle } from "../src/client.js";
import { drawnProps } from "../src/features/copy.js";
import { type DrawnMessage, type OverlayToUiMessage, PROTOCOL_VERSION } from "../src/protocol.js";

const element = (props: object) => ({ $$typeof: Symbol.for("react.transitional.element"), props });

describe("the values an element was drawn with", () => {
  it("keeps what can be written as code, and says what can't", () => {
    const at = new Date();
    expect(drawnProps({ "data-inspa-src": "a", title: "x", n: 2, on: true, none: undefined, style: { width: 5 }, onClick: () => 1, at })).toEqual({
      title: "x",
      n: 2,
      on: true,
      none: null,
      style: { width: 5 },
      onClick: { $fn: true },
      at: { $no: true },
    });
  });

  it("lists the children, elements with their own props, a list in its place", () => {
    const rows = [element({ children: "a" }), element({ children: ["b", 1] })];
    expect(drawnProps({ children: ["Total ", 3, null, rows] })).toEqual({
      children: ["Total ", 3, null, [{ $el: { children: ["a"] } }, { $el: { children: ["b", 1] } }]],
    });
    expect(drawnProps({ children: "a" })).toEqual({ children: ["a"] });
    expect(drawnProps({})).toEqual({});
  });
});

describe("inspa:get-drawn", () => {
  let overlay: OverlayHandle;
  let answers: Array<{ msg: OverlayToUiMessage; origin: string }>;
  beforeEach(() => {
    document.body.innerHTML = `<p data-inspa-src="src/Row.tsx:2:3"><b class="pill" data-inspa-src="src/Pill.tsx:3:10" data-inspa-usage="src/Row.tsx:4:5">Due</b></p>`;
    for (const el of document.querySelectorAll("p, b")) el.getBoundingClientRect = () => new DOMRect(0, 0, 40, 20);
    const pill = { type: function Pill() {}, memoizedProps: { status: "due" }, return: { type: "p", return: null } };
    Object.assign(document.querySelector("b")!, { __reactFiber$x: { type: "b", memoizedProps: { className: "pill", children: "Due" }, return: pill } });
    answers = [];
    overlay = installOverlay({ post: (msg, origin) => answers.push({ msg, origin }), storage: null });
  });
  afterEach(() => overlay.destroy());

  const ask = (origin: string) =>
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          type: "inspa:get-drawn",
          version: PROTOCOL_VERSION,
          requestId: "r1",
          items: [
            { src: "src/Pill.tsx:3:10", usage: "src/Row.tsx:4:5", nth: 0 },
            { src: "src/Pill.tsx:3:10", nth: 1 },
          ],
        },
        source: window.parent,
        origin,
      }),
    );

  it("answers with the element and the component it is the root of, and null for what isn't there", () => {
    ask("http://127.0.0.1:4400");
    const { msg, origin } = answers.find((a) => a.msg.type === "inspa:drawn")!;
    expect(origin).toBe("http://127.0.0.1:4400");
    const { requestId, items } = msg as DrawnMessage;
    expect([requestId, items.length, items[1]]).toEqual(["r1", 2, null]);
    expect(items[0]!.as).toEqual([
      { name: "b", props: { className: "pill", children: ["Due"] } },
      { name: "Pill", props: { status: "due" } },
    ]);
  });

  it("reads a Server Component's props where React keeps them", () => {
    const made = { name: "Pill", props: { status: "due" } };
    const fiber = {
      type: "b",
      memoizedProps: { children: "Due" },
      _debugOwner: made,
      _debugInfo: [{ name: "Card", props: { a: 1 } }, made, { time: 3 }],
      return: null,
    };
    Object.assign(document.querySelector("b")!, { __reactFiber$x: fiber });
    ask("http://127.0.0.1:4400");
    const { items } = answers.find((a) => a.msg.type === "inspa:drawn")!.msg as DrawnMessage;
    expect(items[0]!.as.map((a) => [a.name, a.props])).toEqual([
      ["b", { children: ["Due"] }],
      ["Pill", { status: "due" }],
      ["Card", { a: 1 }],
    ]);
  });

  it("tells an opaque origin nothing", () => {
    ask("null");
    expect(answers.some((a) => a.msg.type === "inspa:drawn")).toBe(false);
  });
});
