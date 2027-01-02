// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Seg } from "./Seg.js";

/** What was done to the page, in order: "read" a laid-out size, or "write" a style. */
let log: string[] = [];

beforeEach(() => {
  log = [];
  const proto = HTMLElement.prototype;
  vi.spyOn(proto, "offsetParent", "get").mockImplementation(function (this: HTMLElement) {
    return this.parentElement;
  });
  const size = (of: (el: HTMLElement) => number) =>
    function (this: HTMLElement) {
      log.push("read");
      return of(this);
    };
  const nth = (el: HTMLElement) => [...(el.parentElement?.querySelectorAll("button") ?? [])].indexOf(el as HTMLButtonElement);
  vi.spyOn(proto, "offsetLeft", "get").mockImplementation(size((el) => nth(el) * 40));
  vi.spyOn(proto, "offsetWidth", "get").mockImplementation(size(() => 40));
  vi.spyOn(proto, "offsetHeight", "get").mockImplementation(size(() => 20));
  const set = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, "left");
  vi.spyOn(CSSStyleDeclaration.prototype, "left", "set").mockImplementation(function (this: CSSStyleDeclaration, v: string) {
    log.push("write");
    if (set?.set) set.set.call(this, v);
    else this.setProperty("left", v);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const options = [
  { id: "a", label: "A" },
  { id: "b", label: "B" },
  { id: "c", label: "C" },
] as const;
const Rows = ({ value }: { value: "a" | "b" | "c" | null }) => (
  <>
    {["One", "Two", "Three"].map((label) => (
      <Seg key={label} label={label} options={options} value={value} onChange={() => {}} />
    ))}
  </>
);
const thumbs = () => [...document.querySelectorAll<HTMLElement>(".ed-seg-thumb")];
const show = async (ui: React.ReactElement, into?: ReturnType<typeof render>) => {
  let r = into;
  await act(async () => {
    if (r) r.rerender(ui);
    else r = render(ui);
  });
  return r!;
};

it("measures every thumb a commit drew before it moves one", async () => {
  const r = await show(<Rows value="b" />);
  expect(thumbs().map((t) => t.style.left)).toEqual(["40px", "40px", "40px"]);
  expect(log.filter((x) => x === "write")).toHaveLength(3);
  expect(log.lastIndexOf("read")).toBeLessThan(log.indexOf("write"));

  log = [];
  await show(<Rows value="c" />, r);
  expect(thumbs().map((t) => t.style.left)).toEqual(["80px", "80px", "80px"]);
  expect(log.lastIndexOf("read")).toBeLessThan(log.indexOf("write"));
});

it("hides the thumb while nothing is picked, and leaves it alone when nothing changed", async () => {
  const r = await show(<Rows value={null} />);
  expect(thumbs().every((t) => t.hidden)).toBe(true);
  await show(<Rows value="a" />, r);
  expect(thumbs().some((t) => t.hidden)).toBe(false);
  log = [];
  await show(<Rows value="a" />, r);
  expect(log).not.toContain("write");
});

it("places a thumb drawn twice before the page is painted on the last choice, once", async () => {
  await act(async () => {
    const r = render(<Rows value="a" />);
    r.rerender(<Rows value="c" />);
  });
  expect(thumbs().map((t) => t.style.left)).toEqual(["80px", "80px", "80px"]);
  expect(log.filter((x) => x === "write")).toHaveLength(3);
});
