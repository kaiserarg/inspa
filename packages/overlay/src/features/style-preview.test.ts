// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { PREVIEW_ATTRIBUTE, SRC_ATTRIBUTE, USAGE_ATTRIBUTE } from "../constants.js";
import type { OverlayContext } from "../context.js";
import { PROTOCOL_VERSION } from "../protocol.js";
import { installStylePreview } from "./style-preview.js";

let computed: Element[];
let selected: Element | null;
let previews: ReturnType<typeof installStylePreview>;

beforeEach(() => {
  document.body.innerHTML = "";
  computed = [];
  selected = null;
  const layer = document.createElement("div");
  document.body.append(layer);
  const ctx = {
    doc: document,
    layer,
    schedule: () => {},
    perfMark: () => {},
    postComputed: (el: Element) => computed.push(el),
    get selected() {
      return selected;
    },
    get extras() {
      return [];
    },
  } as unknown as OverlayContext;
  previews = installStylePreview(ctx);
});

const preview = (src: string, on: { nth?: number; except?: number; changes?: [] } = {}) =>
  previews.onMessage["inspa:style-preview"]!(
    {
      type: "inspa:style-preview",
      version: PROTOCOL_VERSION,
      src,
      component: "PageHeader",
      tag: "h1",
      changes: [{ prop: "margin", value: "var(--space-1) 0px 0px" }],
      ...on,
    },
    new MessageEvent("message"),
  );

describe("dropping the Inspector's previews (#1783)", () => {
  it("the element that showed one gets its computed style read again, even after a hot update moved its stamp", () => {
    const title = document.createElement("h1");
    title.setAttribute(SRC_ATTRIBUTE, "src/layout/PageHeader.tsx:14:9");
    document.body.append(title);
    selected = title;
    preview("src/layout/PageHeader.tsx:14:9");
    expect(title.getAttribute(PREVIEW_ATTRIBUTE)).toBeTruthy();
    // An agent saved a line above it: the page shows it, and the selected title is stamped 15:9 now.
    title.setAttribute(SRC_ATTRIBUTE, "src/layout/PageHeader.tsx:15:9");
    computed = [];
    // Enter: the UI drops the previews before it sends the change (which is then refused).
    previews.dropAll();
    expect(title.hasAttribute(PREVIEW_ATTRIBUTE)).toBe(false);
    // The Inspector learns the title's real value again, not the dropped preview's: the next nudge starts there.
    expect(computed).toEqual([title]);
  });

  it("an element that did not move is read once", () => {
    const title = document.createElement("h1");
    title.setAttribute(SRC_ATTRIBUTE, "src/A.tsx:1:1");
    document.body.append(title);
    selected = title;
    preview("src/A.tsx:1:1");
    computed = [];
    previews.dropAll();
    expect(computed).toEqual([title]);
  });
});

describe("which elements of one source show it", () => {
  const three = () =>
    [0, 1, 2].map((i) => {
      const el = document.createElement("h3");
      el.setAttribute(SRC_ATTRIBUTE, "src/Card.tsx:9:7");
      el.getBoundingClientRect = () => new DOMRect(0, i * 40, 100, 20);
      document.body.append(el);
      return el;
    });
  const shown = (els: Element[]) => els.map((e) => e.hasAttribute(PREVIEW_ATTRIBUTE));

  it("one instance alone, or all but the one that keeps its own value", () => {
    const els = three();
    selected = els[0]!;
    preview("src/Card.tsx:9:7", { nth: 1 });
    expect(shown(els)).toEqual([false, true, false]);
    preview("src/Card.tsx:9:7", { except: 0 });
    expect(shown(els)).toEqual([false, true, true]);
    preview("src/Card.tsx:9:7");
    expect(shown(els)).toEqual([true, true, true]);
  });

  it("goes when the edit it was for moved the element's line", () => {
    const els = three();
    preview("src/Card.tsx:9:7");
    for (const el of els) el.setAttribute(SRC_ATTRIBUTE, "src/Card.tsx:10:7");
    preview("src/Card.tsx:10:7", { changes: [] });
    expect(shown(els)).toEqual([false, false, false]);
  });
});

describe("previews of several uses of one component", () => {
  const SRC = "src/Badge.tsx:4:10";
  const badge = (usage: string) => {
    const el = document.createElement("span");
    el.setAttribute(SRC_ATTRIBUTE, SRC);
    el.setAttribute(USAGE_ATTRIBUTE, usage);
    document.body.append(el);
    return el;
  };
  const paint = (usage: string | undefined, value: string | null) =>
    previews.onMessage["inspa:style-preview"]!(
      {
        type: "inspa:style-preview",
        version: PROTOCOL_VERSION,
        src: SRC,
        component: "Badge",
        tag: "span",
        ...(usage ? { usage } : {}),
        changes: value ? [{ prop: "color", value }] : [],
      },
      new MessageEvent("message"),
    );
  const shows = (el: Element) => {
    const id = el.getAttribute(PREVIEW_ATTRIBUTE);
    const css = document.querySelector("style")?.textContent ?? "";
    return id ? new RegExp(`"${id}"\\] \\{ color: (\\w+)`).exec(css)?.[1] : undefined;
  };

  it("each keeps its own, and dropping one leaves the other", () => {
    const [a, b, c] = [badge("src/A.tsx:1:1"), badge("src/A.tsx:2:1"), badge("src/A.tsx:3:1")];
    selected = b;
    paint("src/A.tsx:1:1", "red");
    paint("src/A.tsx:2:1", "blue");
    expect([shows(a), shows(b), shows(c)]).toEqual(["red", "blue", undefined]);
    paint("src/A.tsx:2:1", null);
    expect([shows(a), shows(b)]).toEqual(["red", undefined]);
  });

  it("one for every use takes the place of those, and is dropped by one use's own", () => {
    const [a, b] = [badge("src/A.tsx:1:1"), badge("src/A.tsx:2:1")];
    paint("src/A.tsx:1:1", "red");
    paint(undefined, "green");
    expect([shows(a), shows(b)]).toEqual(["green", "green"]);
    paint("src/A.tsx:2:1", "blue");
    expect([shows(a), shows(b)]).toEqual([undefined, "blue"]);
  });
});
