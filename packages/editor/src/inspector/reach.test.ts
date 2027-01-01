import { expect, it } from "vitest";
import { answer, appliesTo, ask, hasOwn, isShared, previewOn, reach, setPick } from "./reach.js";

const button = { name: "Button", file: "src/Button.tsx", places: 3, pages: ["/"] };

it("asks once for what is picked, and again after another pick", async () => {
  setPick("a");
  const first = ask(button);
  expect(reach.getState().asking?.part).toBe(button);
  answer("Button", "all");
  expect(await first).toBe("all");
  expect(reach.getState().asking).toBeNull();
  expect(await ask(button)).toBe("all");

  setPick("b");
  const again = ask(button);
  setPick("c");
  // They went on to something else: nothing is to be changed.
  expect(await again).toBeNull();
  expect(reach.getState().asking).toBeNull();
});

it("never asks about what is used once", () => {
  expect(isShared(button)).toBe(true);
  expect(isShared({ ...button, places: 1 })).toBe(false);
  expect(isShared({ ...button, places: 1, pages: ["/", "/a"] })).toBe(true);
});

it("an edit is the component's until Instance is picked, and shows on what it changes", () => {
  setPick("card");
  const el = { src: "src/Card.tsx:9:7", sites: ["src/Page.tsx:4:7"], nth: 1 };
  expect(appliesTo({ src: "src/Page.tsx:2:3" })).toEqual({});
  reach.setState({ instance: { component: "Card", places: 3, pages: ["/"], list: false, overrides: ["font-size"], ...el } });
  expect(appliesTo(el)).toEqual({ appliesTo: "component", sites: el.sites });
  expect(previewOn(el, ["color"])).toEqual({});
  // This one has its own size: the component's new one shows on the others.
  expect(previewOn(el, ["font-size"])).toEqual({ except: 1 });
  answer("Card", "here");
  expect(appliesTo(el)).toEqual({ appliesTo: "one", sites: el.sites });
  expect(previewOn(el, ["color"])).toEqual({ nth: 1 });
  expect(previewOn({ ...el, usage: "src/Page.tsx:4:7" }, ["color"])).toEqual({ usage: "src/Page.tsx:4:7" });
  // The next pick starts from the component again.
  setPick("another");
  expect(appliesTo(el).appliesTo).toBe("component");
});

it("a second edit right after the first is still the instance's, though the first moved its line", () => {
  setPick("card");
  const at = { src: "src/Card.tsx:9:7#a.b", sites: ["src/Page.tsx:4:7#c.d"] };
  reach.setState({ instance: { component: "Card", places: 3, pages: ["/"], list: false, overrides: [], ...at, pick: "card" } });
  answer("Card", "here");
  expect(appliesTo({ src: "src/Card.tsx:9:7#new.b", sites: ["src/Page.tsx:4:7"] }).appliesTo).toBe("one");
  expect(appliesTo({ src: "src/Card.tsx:10:7", sites: at.sites }).appliesTo).toBe("one");
  setPick("other");
  expect(appliesTo({ src: "src/Card.tsx:10:7", sites: at.sites }).appliesTo).toBe("component");
});

it("a value of its own is found by the property a field is for", () => {
  expect(hasOwn(["font-size"], "font-size")).toBe(true);
  expect(hasOwn(["font-size"], "color")).toBe(false);
  expect(hasOwn(["padding"], "padding-left")).toBe(true);
  expect(hasOwn(["background"], "background-color")).toBe(true);
});
