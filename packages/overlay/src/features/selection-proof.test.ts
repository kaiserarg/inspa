// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { askLocation, checkAsked, MAX_ASKED } from "../asked-locations.js";
import { COMPONENT_ATTRIBUTE, SRC_ATTRIBUTE, USAGE_ATTRIBUTE } from "../constants.js";
import type { OverlayContext } from "../context.js";
import { describeElement } from "../element.js";
import type { OverlayToUiMessage } from "../protocol.js";
import { hashSource, sourceMark } from "../runtime-source/hash.js";
import { installPluginRevHook, PLUGIN_MARKS, pluginRevOf, pluginRevStatement, PLUGIN_REVS } from "../runtime-source/plugin-revs.js";
import { revsOf } from "../runtime-source/versions.js";
import { HOT_UPDATE_EVENT } from "../style-sync.js";
import { installSelectionProof } from "./selection-proof.js";

const FILE = "src/App.tsx";
const V1 = "export const App = () => <h1>one</h1>;\n";
const V2 = 'export const App = () => <h1 className="hero">one</h1>;\n';

/** What a module of the build plugin runs when it loads: the statement the plugin appends. */
const runModule = (file: string, text: string, stamped: [number, number][] = []) => new Function("window", pluginRevStatement(file, text, stamped))(window);

let posted: OverlayToUiMessage[];
let selected: Element | null;
let extras: Element[];
let dispose: (() => void) | undefined;

function install(): void {
  const ctx = {
    win: window,
    doc: document,
    post: (message: OverlayToUiMessage) => posted.push(message),
    get selected() {
      return selected;
    },
    get extras() {
      return extras;
    },
  } as unknown as OverlayContext;
  context = ctx;
  const feature = installSelectionProof(ctx);
  dispose = () => feature.dispose?.();
  render = () => feature.render?.();
}
let render: () => void = () => {};
let context: OverlayContext;

function stamped(src: string, usage?: string): Element {
  const el = document.createElement("h1");
  el.setAttribute(SRC_ATTRIBUTE, src);
  if (usage) el.setAttribute(USAGE_ATTRIBUTE, usage);
  document.body.append(el);
  return el;
}

beforeEach(() => {
  posted = [];
  selected = null;
  extras = [];
  document.body.innerHTML = "";
  delete (window as unknown as Record<string, unknown>)[PLUGIN_REVS];
  delete (window as unknown as Record<string, unknown>)[PLUGIN_MARKS];
});
afterEach(() => dispose?.());

describe("the build plugin's modules say which text they run (#1586)", () => {
  it("the appended statement records the text's hash; describeElement reads it (revsOf is the runtime lookup's only)", () => {
    runModule(FILE, V1);
    expect(pluginRevOf(window, FILE)).toBe(hashSource(V1));
    expect(revsOf(window, [FILE, "src/Other.tsx"])).toBeUndefined();
    expect(describeElement(stamped(`${FILE}:1:25`)).rev).toEqual({ [FILE]: hashSource(V1) });
    // A hot update runs the new module: the new text.
    runModule(FILE, V2);
    expect(pluginRevOf(window, FILE)).toBe(hashSource(V2));
  });

  it("anything else in that property is not a hash", () => {
    (window as unknown as Record<string, unknown>)[PLUGIN_REVS] = { [FILE]: "not a hash" };
    expect(pluginRevOf(window, FILE)).toBeUndefined();
    expect(describeElement(stamped(`${FILE}:1:25`)).rev).toBeUndefined();
  });
});

describe("a stamp is only ever paired with the text it was rendered from (#1754, QA on PR #1781)", () => {
  // The title at 2:3; an agent saves a <span> above it: the span is at 2:3 and the title at 3:3.
  const OLD = "export const H = () => (\n  <h1>Title</h1>\n);\n";
  const NEW = "export const H = () => (\n  <span>New</span>\n  <h1>Title</h1>\n);\n";
  const PROPS = "__reactProps$test";
  const reactElement = (src: string) => {
    const el = stamped(src);
    (el as unknown as Record<string, unknown>)[PROPS] = { children: "Title" };
    return el;
  };
  const tokenIn = (text: string, line: number, column: number) => `${FILE}:${line}:${column}#${hashSource(text)}.${sourceMark(text, line, column)!.text}`;
  let removeHook: () => void = () => {};
  beforeEach(() => (removeHook = installPluginRevHook(window)));
  afterEach(() => removeHook());

  it("an element inside a component is proven with the place the component is used, where words handed to it are written", () => {
    const PAGE = 'export const P = () => <H title="Hi" />;\n';
    runModule(FILE, OLD, [[2, 3]]);
    runModule("src/Page.tsx", PAGE, [[1, 24]]);
    const root = stamped(`${FILE}:1:9`, "src/Page.tsx:1:24");
    const title = stamped(`${FILE}:2:3`);
    root.append(title);
    const site = `src/Page.tsx:1:24#${hashSource(PAGE)}.${sourceMark(PAGE, 1, 24)!.text}`;
    expect(describeElement(title).tokens).toEqual({ [`${FILE}:2:3`]: tokenIn(OLD, 2, 3), "src/Page.tsx:1:24": site });
  });

  it("the module ran again but React has not rendered the element again: its stamp is the old text's, never the new text's mark at that place", () => {
    runModule(FILE, OLD, [[2, 3]]);
    const title = reactElement(`${FILE}:2:3`);
    expect(describeElement(title).tokens).toEqual({ [`${FILE}:2:3`]: tokenIn(OLD, 2, 3) });
    runModule(FILE, NEW, [
      [2, 3],
      [3, 3],
    ]);
    // Not the span's mark with the new text: the old text's token, which the server refuses for the file as it is.
    expect(describeElement(title).tokens).toEqual({ [`${FILE}:2:3`]: tokenIn(OLD, 2, 3) });
    expect(describeElement(title).tokens![`${FILE}:2:3`]).not.toBe(tokenIn(NEW, 2, 3));
    // React renders it again from the new module: the new stamp and the new text.
    title.setAttribute(SRC_ATTRIBUTE, `${FILE}:3:3`);
    (title as unknown as Record<string, unknown>)[PROPS] = { children: "Title" };
    expect(describeElement(title).tokens).toEqual({ [`${FILE}:3:3`]: tokenIn(NEW, 3, 3) });
    expect(sourceMark(NEW, 3, 3)!.tag).toBe("h1");
  });

  it("an element React keeps for good (in state) stays the old text's; one that cannot be told (no React props once the module ran again) has no token", () => {
    runModule(FILE, OLD, [[2, 3]]);
    const kept = reactElement(`${FILE}:2:3`);
    runModule(FILE, NEW, [
      [2, 3],
      [3, 3],
    ]);
    runModule(FILE, `${NEW}// again\n`, [
      [2, 3],
      [3, 3],
    ]);
    expect(describeElement(kept).tokens).toEqual({ [`${FILE}:2:3`]: tokenIn(OLD, 2, 3) });
    delete (kept as unknown as Record<string, unknown>)[PROPS];
    expect(describeElement(kept).tokens).toBeUndefined();
  });

  it("the proof posted after a hot update is the element's own: none while it still shows the old text, the new one once it is rendered again at the same place", () => {
    const BELOW = `${OLD}// a line below\n`;
    runModule(FILE, OLD, [[2, 3]]);
    install();
    selected = reactElement(`${FILE}:2:3`);
    render();
    runModule(FILE, NEW, [
      [2, 3],
      [3, 3],
    ]);
    window.dispatchEvent(new Event(HOT_UPDATE_EVENT));
    expect(posted).toEqual([]); // the old stamp is not proven with the span's mark
    // A change below it instead: rendered again at the same place, the same source there.
    runModule(FILE, BELOW, [[2, 3]]);
    (selected as unknown as Record<string, unknown>)[PROPS] = { children: "Title" };
    render();
    expect(posted).toMatchObject([{ element: { src: `${FILE}:2:3`, tokens: { [`${FILE}:2:3`]: tokenIn(BELOW, 2, 3) } } }]);
  });
});

describe("a build plugin page makes selection tokens (#1754)", () => {
  it("from the text its module runs and the mark it recorded for the stamp: the server's token for the same place", () => {
    runModule(FILE, V1, [[1, 26]]);
    const info = describeElement(stamped(`${FILE}:1:26`));
    // What core's makeSelectionToken makes for it (packages/vite-plugin/test/plugin-revs.test.ts holds the two together).
    expect(info.tokens).toEqual({ [`${FILE}:1:26`]: `${FILE}:1:26#${hashSource(V1)}.${sourceMark(V1, 1, 26)!.text}` });
    expect(info.mark).toEqual(sourceMark(V1, 1, 26));
    // A stamp the module recorded no mark for has no token (it cannot be proven).
    expect(describeElement(stamped(`${FILE}:1:1`)).tokens).toBeUndefined();
  });
});

describe("inspa:selection-proof: the page re-shares the selection when it runs a new text (#1586)", () => {
  it("a hot update the page applied, same location: posts the new proof once", () => {
    runModule(FILE, V1);
    install();
    selected = stamped(`${FILE}:1:25`);
    render(); // what the overlay's own inspa:select said: nothing to post
    expect(posted).toEqual([]);
    runModule(FILE, V2);
    window.dispatchEvent(new Event(HOT_UPDATE_EVENT));
    expect(posted).toEqual([
      { type: "inspa:selection-proof", version: expect.any(Number), element: { src: `${FILE}:1:25`, rev: { [FILE]: hashSource(V2) } }, extras: [] },
    ]);
    render();
    window.dispatchEvent(new Event(HOT_UPDATE_EVENT));
    expect(posted).toHaveLength(1);
  });

  it("a hot update that takes the usage away for a moment: the new proof is posted once it is back", () => {
    runModule(FILE, V1);
    selected = stamped("src/Title.tsx:1:1", `${FILE}:1:25`);
    install();
    render();
    selected.removeAttribute(USAGE_ATTRIBUTE);
    render();
    runModule(FILE, V2);
    selected.setAttribute(USAGE_ATTRIBUTE, `${FILE}:1:25`);
    render();
    render();
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ type: "inspa:selection-proof", element: { usage: `${FILE}:1:25`, rev: { [FILE]: hashSource(V2) } } });
  });

  it("a hot update that failed (the module did not run again): nothing is posted", () => {
    runModule(FILE, V1);
    install();
    selected = stamped(`${FILE}:1:25`);
    render();
    window.dispatchEvent(new Event(HOT_UPDATE_EVENT));
    render();
    expect(posted).toEqual([]);
  });

  it("a new selection or a moved one is the overlay's own inspa:select: not posted again", () => {
    runModule(FILE, V1);
    install();
    selected = stamped(`${FILE}:1:25`);
    render();
    selected.setAttribute(SRC_ATTRIBUTE, `${FILE}:3:25`); // moved: the overlay posts `restored: "moved"`
    runModule(FILE, V2);
    render();
    selected = stamped(`${FILE}:9:1`);
    render();
    expect(posted).toEqual([]);
  });

  it("an element of the selection that is gone (mid hot update): nothing until the overlay re-finds it", () => {
    runModule(FILE, V1);
    install();
    selected = stamped(`${FILE}:1:25`);
    extras = [stamped(`${FILE}:2:1`)];
    render();
    extras[0]!.remove();
    runModule(FILE, V2);
    render();
    expect(posted).toEqual([]);
  });

  it("the extras' proof goes with the primary's", () => {
    runModule(FILE, V1);
    install();
    extras = [stamped(`${FILE}:2:1`)];
    selected = stamped(`${FILE}:1:25`, "src/Page.tsx:4:5");
    render();
    runModule(FILE, V2);
    render();
    expect(posted).toMatchObject([
      { element: { src: `${FILE}:1:25`, usage: "src/Page.tsx:4:5" }, extras: [{ src: `${FILE}:2:1`, rev: { [FILE]: hashSource(V2) } }] },
    ]);
  });
});

describe("inspa:location-proof: a place around the selection, asked for without selecting it", () => {
  const AT = `${FILE}:1:26`;
  const proofIn = (text: string) => ({
    type: "inspa:location-proof",
    version: expect.any(Number),
    src: AT,
    tokens: { [AT]: `${AT}#${hashSource(text)}.${sourceMark(text, 1, 26)!.text}` },
  });
  const hotUpdate = () => window.dispatchEvent(new Event(HOT_UPDATE_EVENT));

  it("is proven at once, and again when its file has another text, also drawn anew", () => {
    runModule(FILE, V1, [[1, 26]]);
    install();
    selected = stamped("src/Title.tsx:1:1");
    const around = stamped(AT);
    askLocation(context, AT, around);
    expect(posted).toEqual([proofIn(V1)]);
    hotUpdate();
    expect(posted).toHaveLength(1);
    around.remove();
    runModule(FILE, V2, [[1, 26]]);
    hotUpdate();
    expect(posted).toHaveLength(1); // not there in the middle of the update
    stamped(AT);
    hotUpdate();
    expect(posted).toEqual([proofIn(V1), proofIn(V2)]);
  });

  it("is forgotten when something else is selected", () => {
    runModule(FILE, V1, [[1, 26]]);
    install();
    selected = stamped("src/Title.tsx:1:1");
    askLocation(context, AT, stamped(AT));
    selected = stamped("src/Title.tsx:2:1");
    runModule(FILE, V2, [[1, 26]]);
    hotUpdate();
    expect(posted).toEqual([proofIn(V1)]);
  });

  describe("only ever for the element that was asked about", () => {
    const PAGE = "src/Page.tsx";
    const SITE = `${PAGE}:2:3`;
    const page = (...titles: string[]) => `<main>\n${titles.map((title) => `  <Card title="${title}" />\n`).join("")}</main>\n`;
    /** The module runs with this text. */
    const load = (...titles: string[]) =>
      runModule(
        PAGE,
        page(...titles),
        titles.map((_, i) => [i + 2, 3]),
      );
    const tokenIn = (text: string, nth = 0) => {
      const site = `${PAGE}:${nth + 2}:3`;
      return { [site]: `${site}#${hashSource(text)}.${sourceMark(text, nth + 2, 3)!.text}` };
    };
    /** The root of a `<Card>` used on `line`: no text of its own, so every use has the same fingerprint. */
    const card = (line: number, title: string, component = "Card") => {
      const el = stamped("src/Card.tsx:3:5", `${PAGE}:${line}:3`);
      el.setAttribute(COMPONENT_ATTRIBUTE, component);
      el.innerHTML = `<b>${title}</b>`;
      return el;
    };
    const proofs = () => posted.flatMap((m) => (m.type === "inspa:location-proof" ? [m.tokens] : []));
    /** Asks about the first of these cards; then the page runs `after`, as `draw` leaves it. */
    const shift = (before: string[], after: string[], draw: (cards: Element[]) => void) => {
      load(...before);
      install();
      selected = stamped("src/Title.tsx:1:1");
      const cards = before.map((title, i) => card(i + 2, title));
      askLocation(context, SITE, cards[0]!);
      expect(proofs()).toEqual([tokenIn(page(...before))]);
      draw(cards);
      load(...after);
      hotUpdate();
      return proofs().slice(1);
    };
    const redraw =
      (...titles: string[]) =>
      (cards: Element[]) => {
        for (const el of cards) el.remove();
        titles.forEach((title, i) => card(i + 2, title));
      };

    const moved: [string, string[], string[], (cards: Element[]) => void][] = [
      ["another use added above it, all drawn anew", ["a"], ["new", "a"], redraw("new", "a")],
      ["another use added above it, React reusing the node", ["a"], ["new", "a"], ([el]) => ((el!.innerHTML = "<b>new</b>"), card(3, "a"))],
      ["it was removed and the next one moved up", ["a", "b"], ["b"], redraw("b")],
      ["it changed places with the next one", ["a", "b"], ["b", "a"], redraw("b", "a")],
      ["the node stayed and moved down a line", ["a"], ["new", "a"], ([el]) => (card(2, "new"), el!.setAttribute(USAGE_ATTRIBUTE, `${PAGE}:3:3`))],
      ["another one like it is at its place now that it was removed", ["a", "a"], ["a"], redraw("a")],
      ["another component there", ["a"], ["c"], (cards) => (cards[0]!.remove(), card(2, "c", "Panel"))],
      ["the node stayed and is another component now", ["a"], ["c"], ([el]) => el!.setAttribute(COMPONENT_ATTRIBUTE, "Panel")],
    ];
    it.each(moved)("no proof: %s", (_, before, after, draw) => {
      expect(shift(before, after, draw)).toEqual([]);
    });

    const stayed: [string, string[], string[]][] = [
      ["it was duplicated: the copy goes after it", ["a", "b"], ["a", "a", "b"]],
      ["one after it was removed", ["a", "b", "c"], ["a", "c"]],
      ["one was added after it", ["a"], ["a", "new"]],
      ["it was duplicated, with another one like it below", ["a", "a"], ["a", "a", "a"]],
    ];
    it.each(stayed)("proven again: %s", (_, before, after) => {
      expect(shift(before, after, redraw(...after))).toEqual([tokenIn(page(...after))]);
    });

    /** Names that draw no words: an icon each, so they all have the same text. */
    const ICON = /^[A-Z]/;
    const drawIcons = (...names: string[]) => {
      for (const el of document.querySelectorAll(`[${USAGE_ATTRIBUTE}]`)) el.remove();
      return names.map((name, i) => {
        const el = card(i + 2, name);
        if (ICON.test(name)) el.innerHTML = `<i class="${name}"></i>`;
        return el;
      });
    };

    it.each([
      ["another use", ["a", "a"], ["new", "a", "a"]],
      ["another use without words, as they are", ["Line", "Line"], ["Star", "Line", "Line"]],
    ])("no proof: added above two that look the same, asked about the second: %s", (_, before, after) => {
      load(...before);
      install();
      selected = stamped("src/Title.tsx:1:1");
      const second = drawIcons(...before)[1]!;
      askLocation(context, `${PAGE}:3:3`, second);
      drawIcons(...after);
      load(...after);
      hotUpdate();
      expect(proofs()).toEqual([tokenIn(page(...before), 1)]);
    });

    it("proven again each time it is duplicated", () => {
      const uses = ["a", "b"];
      load(...uses);
      install();
      selected = stamped("src/Title.tsx:1:1");
      askLocation(context, SITE, drawIcons(...uses)[0]!);
      for (let n = 1; n <= 3; n++) {
        uses.unshift("a");
        drawIcons(...uses);
        load(...uses);
        hotUpdate();
        expect(proofs()).toHaveLength(n + 1);
        expect(proofs().at(-1)).toEqual(tokenIn(page(...uses)));
      }
    });

    it("proven again when it is duplicated after its words were changed", () => {
      expect(shift(["a", "b"], ["c", "b"], redraw("c", "b"))).toHaveLength(1);
      for (const el of document.querySelectorAll(`[${USAGE_ATTRIBUTE}]`)) el.remove();
      redraw("c", "c", "b")([]);
      load("c", "c", "b");
      hotUpdate();
      expect(proofs().at(-1)).toEqual(tokenIn(page("c", "c", "b")));
    });

    it("no proof: another element with its own text at the location, in a new node or the same one", () => {
      for (const reuse of [false, true]) {
        document.body.innerHTML = "";
        posted = [];
        runModule(FILE, V1, [[1, 26]]);
        install();
        selected = stamped("src/Title.tsx:1:1");
        const title = stamped(AT);
        title.textContent = "one";
        askLocation(context, AT, title);
        if (!reuse) title.remove();
        (reuse ? title : stamped(AT)).textContent = "two";
        runModule(FILE, V2, [[1, 26]]);
        hotUpdate();
        expect(posted).toEqual([proofIn(V1)]);
        dispose?.();
      }
    });

    it("the same use drawn anew, or with other words in it, is proven again", () => {
      expect(shift(["a", "b"], ["a", "c"], redraw("a", "c"))).toEqual([tokenIn(page("a", "c"))]);
      document.body.innerHTML = "";
      posted = [];
      dispose?.();
      expect(shift(["a", "b"], ["other", "b"], redraw("other", "b"))).toEqual([tokenIn(page("other", "b"))]);
    });
  });

  it("with nothing ever selected, as in the frame of another design, only the last ones asked are kept", () => {
    runModule(FILE, V1, [[1, 26]]);
    install();
    const first = stamped(AT);
    askLocation(context, AT, first);
    for (let i = 0; i < MAX_ASKED; i++) askLocation(context, `src/Other.tsx:${i + 1}:1`, stamped(`src/Other.tsx:${i + 1}:1`));
    runModule(FILE, V2, [[1, 26]]);
    checkAsked(context);
    expect(posted).toEqual([proofIn(V1)]);
  });
});
