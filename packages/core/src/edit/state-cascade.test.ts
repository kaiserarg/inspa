import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { editMotion, type MotionPatch, type OnPage, parseOnPage, readMotion } from "./motion.js";
import { beatenBy, covers, placeOf, setInBody, stateRules } from "./state-cascade.js";

describe("shorthands", () => {
  it.each([
    ["background", "background-color", true],
    ["border", "border-color", true],
    ["border-top", "border-width", true],
    ["border-color", "border", true],
    ["border-radius", "border", false],
    ["border-top-left-radius", "border-radius", true],
    ["border-color", "color", false],
  ])("%s says something about %s: %s", (name, prop, says) => expect(covers(name, prop)).toBe(says));

  it.each([
    ["a colour-only background takes the colour", " background: red; ", "background-color", " background: blue; "],
    ["a background with a picture keeps it", " background: url(a.png) red; ", "background-color", " background: url(a.png) red; background-color: blue; "],
    ["a later colour-only shorthand takes it", " background-color: a; background: b; ", "background-color", " background-color: a; background: blue; "],
    ["a later shorthand is written after", " border-color: a; border: 1px solid b; ", "border-color", " border: 1px solid b; border-color: blue; "],
    ["an important one stays important", " color: red !important; ", "color", " color: red !important; color: blue !important; "],
  ])("%s", (_, body, prop, out) => {
    expect(setInBody(body, prop, "blue")).toBe(out);
  });
});

describe("which rule shows", () => {
  const on = { classes: ["btn", "primary"], tag: "button", above: ["div.card", "html.dark"] };
  const beaten = (css: string, mine: string) => {
    const rules = stateRules([{ text: css, classes: on.classes }], on, "hover");
    const r = rules.find((x) => x.selector === mine)!;
    return beatenBy(rules, "color", placeOf(mine, 0, r.rule.bodyStart))?.selector ?? null;
  };
  const mine = ".btn:hover { color: a; }";

  it.each([
    ["a later one as specific", `${mine} .primary:hover { color: b; }`, ".primary:hover"],
    ["an earlier one as specific", `.primary:hover { color: b; } ${mine}`, null],
    ["a more specific one earlier", `.btn.primary { color: b; } .card .btn:hover { color: c; } ${mine}`, ".card .btn:hover"],
    ["a less specific one later", `${mine} .primary { color: b; } button:hover { color: c; }`, null],
    ["an important one", `.primary { color: b !important; } ${mine}`, ".primary"],
    ["one for an ancestor it doesn't have", `${mine} .nav .btn:hover { color: b; }`, null],
    ["one for another state or condition", `${mine} .btn.primary:disabled { color: b; } .primary:active:hover { color: c; }`, null],
    ["a hover media query", `${mine} @media (hover: hover) { .primary:hover { color: b; } }`, ".primary:hover"],
    ["a nested rule", `${mine} .primary { &:hover { color: b; } }`, ".primary:hover"],
    ["a list", `${mine} a:hover, .primary:hover { color: b; }`, ".primary:hover"],
  ])("%s", (_, css, winner) => expect(beaten(css, ".btn:hover")).toBe(winner));

  it("between two files, as specific is not certain", () => {
    const rules = stateRules(
      [
        { text: mine, classes: on.classes },
        { text: ".primary:hover { color: b; }", classes: on.classes },
      ],
      on,
      "hover",
    );
    expect(beatenBy(rules, "color", placeOf(".btn:hover", 0, rules[0]!.rule.bodyStart))?.selector).toBe(".primary:hover");
  });

  it("reads the page's part of a request and nothing else", () => {
    expect(parseOnPage({ classes: ["a", 1], tag: "<x>", width: -1 })).toEqual({ classes: ["a"] });
    expect(parseOnPage({ classes: [] })).toBeUndefined();
    expect(parseOnPage("a")).toBeUndefined();
  });
});

describe("a state edit on a button with variants", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "inspa-cascade-"));
    await mkdir(path.join(root, "src"), { recursive: true });
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  const CSS = `.btn {\n  padding: 4px;\n}\n\n.btn--primary {\n  background: navy;\n}\n\n.btn--primary:hover {\n  background: blue;\n}\n\n.btn--secondary:hover {\n  background: grey;\n}\n`;
  const BUTTON = `import "./b.css";\nexport function Button({ variant = "primary", className }) {\n  const classes = ["btn", \`btn--\${variant}\`, className].filter(Boolean).join(" ");\n  return <button className={classes}>x</button>;\n}\n`;
  const PAGE = `import { Button } from "./Button";\nexport const Page = () => <Button>New</Button>;\n`;
  const page: OnPage = { tag: "button", classes: ["btn", "btn--primary"] };
  const put = (f: string, t: string) => writeFile(path.join(root, f), t);
  const css = () => readFile(path.join(root, "src/b.css"), "utf8");
  const setup = async (sheet = CSS) => {
    await put("src/Button.tsx", BUTTON);
    await put("src/Page.tsx", PAGE);
    await put("src/b.css", sheet);
  };
  const every = { src: "src/Button.tsx:4:10", all: true, on: page };
  const one = { src: "src/Page.tsx:2:27", definition: "src/Button.tsx:4:10", on: page };
  const states = (state: "hover" | "active" | "focusVisible", value: string, prop = "background-color"): MotionPatch => ({
    states: { [state]: [{ prop, value }] },
  });

  it("goes into the variant's own hover rule, and is taken back from it", async () => {
    await setup();
    await editMotion(root, { ...every, patch: states("hover", "#112233") });
    expect(await css()).toBe(CSS.replace("background: blue;", "background: #112233;"));
    expect((await readMotion(root, every)).stateProps?.hover).toEqual(["background-color"]);
    await editMotion(root, { ...every, patch: states("hover", "", "background") });
    expect(await css()).toBe(CSS.replace(".btn--primary:hover {\n  background: blue;\n}\n\n", ""));
  });

  it.each(["active", "focusVisible"] as const)("%s is written so that it shows, and taking it back leaves the file as it was", async (state) => {
    await setup();
    await editMotion(root, { ...every, patch: states(state, "#445566") });
    const text = await css();
    const pseudo = state === "active" ? ":active" : ":focus-visible";
    expect(text).toContain(`.btn${pseudo} {\n  background-color: #445566;`);
    // Pressed is hovered too, so it comes after the variant's hover rule.
    if (state === "active") expect(text.indexOf(".btn:active")).toBeGreaterThan(text.indexOf(".btn--primary:hover"));
    await editMotion(root, { ...every, patch: states(state, "") });
    expect(await css()).toBe(CSS);
  });

  it("one use gets a rule of its own after the variant's, which is left alone", async () => {
    await setup();
    await editMotion(root, { ...one, patch: states("hover", "#112233") });
    const text = await css();
    expect(text).toContain("background: blue;");
    expect(text.indexOf(".btn.button-motion:hover")).toBeGreaterThan(text.indexOf(".btn--primary:hover"));
    expect(await readFile(path.join(root, "src/Page.tsx"), "utf8")).toContain("button-motion");
  });

  it("writes nothing when another rule wins whatever is written", async () => {
    const sheet = `${CSS}\n.btn.btn--primary:hover,\n.x {\n  background: red;\n}\n`;
    await setup(sheet);
    await expect(editMotion(root, { ...every, patch: states("hover", "#112233") })).rejects.toMatchObject({ reason: "hidden" });
    expect(await css()).toBe(sheet);
  });
});
