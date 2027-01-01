// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { asSize, chromeRect, chromeWindow, readSize, showSize, toChrome, uiScale, writeSize } from "./interfaceSize.js";

const html = document.documentElement;

afterEach(() => {
  showSize(100);
  localStorage.clear();
  document.cookie = "inspa-size=; path=/; max-age=0";
  vi.unstubAllGlobals();
});

describe("interface size", () => {
  it("takes only the sizes it offers: anything else is 100", () => {
    expect([90, "125", 150, 0, 200, "big", null, undefined].map(asSize)).toEqual([90, 125, 150, 100, 100, 100, 100, 100]);
  });

  it("is kept for the next start, and says that the layout changed", () => {
    const resized = vi.fn();
    window.addEventListener("resize", resized);
    writeSize(125);
    expect([html.dataset.uiSize, uiScale(), readSize(), localStorage.getItem("inspa:interface-size")]).toEqual(["125", 1.25, 125, "125"]);
    expect(document.cookie).toContain("inspa-size=125");
    // The same size again changes nothing: tabs tell each other, and that must end.
    writeSize(125);
    expect(resized).toHaveBeenCalledTimes(1);
    window.removeEventListener("resize", resized);
  });

  it("leaves nothing on the page at 100", () => {
    writeSize(150);
    writeSize(100);
    expect([html.hasAttribute("data-ui-size"), html.style.getPropertyValue("--ui-zoom"), uiScale(), localStorage.getItem("inspa:interface-size")]).toEqual([
      false,
      "",
      1,
      null,
    ]);
  });

  it("turns screen px into the chrome's", () => {
    vi.stubGlobal("innerWidth", 1280);
    vi.stubGlobal("innerHeight", 820);
    showSize(125);
    expect(toChrome(100)).toBe(80);
    expect(chromeWindow()).toEqual({ width: 1024, height: 656 });
    const el = { getBoundingClientRect: () => new DOMRect(25, 50, 100, 200) } as Element;
    expect(chromeRect(el)).toMatchObject({ left: 20, top: 40, right: 100, bottom: 200, width: 80, height: 160 });
  });
});
