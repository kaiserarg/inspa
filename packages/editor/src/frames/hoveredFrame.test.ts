// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createViewStore } from "../view.js";
import { trackHoveredFrame } from "./hoveredFrame.js";

const view = createViewStore();
let stop = () => {};
const at = (id: string) => document.getElementById(id)!;
const send = (type: "pointerover" | "pointerout", on: Element, other: Element | null) =>
  on.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: other }));
const hovered = () => view.getState().hoveredFrame;

beforeEach(() => {
  document.body.innerHTML = `
    <div class="ed-fr" data-frame="s1"><i id="in1"></i><i id="skeleton"></i></div>
    <div class="ed-fr" data-frame="s2"><i id="in2"></i></div>
    <div id="bar"></div>`;
  view.getState().setHoveredFrame(null);
  stop = trackHoveredFrame(window, view);
});
afterEach(() => stop());

describe("the hovered frame", () => {
  it("is the one the pointer is in, and none outside them", () => {
    send("pointerover", at("in1"), null);
    expect(hovered()).toBe("s1");
    send("pointerover", at("in2"), at("in1"));
    expect(hovered()).toBe("s2");
    send("pointerover", at("bar"), at("in2"));
    expect(hovered()).toBeNull();
  });

  it("is let go when what the pointer was on is gone: no pointerout comes then", () => {
    send("pointerover", at("skeleton"), null);
    const frame = at("skeleton").parentElement!;
    at("skeleton").remove();
    send("pointerover", at("bar"), frame);
    expect(hovered()).toBeNull();
  });

  it("is let go when the pointer leaves the window, and stays on a move inside the frame", () => {
    send("pointerover", at("in1"), null);
    send("pointerout", at("in1"), at("skeleton"));
    expect(hovered()).toBe("s1");
    send("pointerout", at("skeleton"), null);
    expect(hovered()).toBeNull();
  });
});
