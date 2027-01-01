// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SHORTCUTS, SHORTCUT_GROUPS } from "./keys.js";
import { typeAhead } from "./overlay/typeAhead.js";
import { installSingleKeyGate, isSingleKey, setSingleKeys, shownKeys, singleKeysOn } from "./singleKeys.js";
import { TOOLS } from "./ToolBar.js";
import { TOOLS as DRAW_TOOLS } from "./scene/draw.js";

/** Every shortcut the editor names: the sheet's, the Settings list's, the toolbar's and the drawing tools'. */
const ALL = [
  ...SHORTCUT_GROUPS.flatMap((g) => g.rows.flatMap((r) => r.keys)),
  ...SHORTCUTS.flatMap((s) => s.keys.split(" / ")),
  ...TOOLS.map((t) => t.key),
  ...DRAW_TOOLS.map((t) => t.key),
].filter((k) => k !== "to");

/** What stays: anything with ⌘, ⌃ or ⌥, and the keys that type nothing. A new key has to be one or the other. */
const STAYS = /[⌘⌃⌥]|^⇧?(Space|Esc|Tab|Enter|Delete|F6|[←→↑↓↵⌫])$|^⇧$/u;

/** The press that `keys` without ⌘ makes. */
const press = (keys: string) => ({ key: keys.replace(/^⇧(?=.)/u, "").toLowerCase(), shiftKey: keys.length > 1 && keys.startsWith("⇧") });

let removeGate: () => void;
let heard: string[];
const hear = (e: KeyboardEvent) => void heard.push(e.key);

function send(key: string, init: KeyboardEventInit = {}, target: Element = document.body): boolean {
  heard = [];
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
  return heard.length > 0;
}

beforeEach(() => {
  removeGate = installSingleKeyGate();
  window.addEventListener("keydown", hear, true);
  document.addEventListener("keydown", hear);
});
afterEach(() => {
  removeGate();
  window.removeEventListener("keydown", hear, true);
  document.removeEventListener("keydown", hear);
  setSingleKeys(true);
  document.body.innerHTML = "";
});

describe("the switch for shortcuts of one key", () => {
  it("is on until switched off, and is kept", () => {
    expect(singleKeysOn()).toBe(true);
    setSingleKeys(false);
    expect(singleKeysOn()).toBe(false);
    expect(document.cookie).toContain("inspa-single-keys=off");
    setSingleKeys(true);
    expect(singleKeysOn()).toBe(true);
  });

  it.each([...new Set(ALL)])("%s is switched off or is one that stays", (keys) => {
    expect(isSingleKey(keys)).toBe(!STAYS.test(keys));
    if (!isSingleKey(keys)) return void expect(shownKeys(keys)).toBe(keys);
    const { key, shiftKey } = press(keys);
    expect(send(key, { shiftKey })).toBe(true);
    setSingleKeys(false);
    expect(send(key, { shiftKey })).toBe(false);
    expect(shownKeys(keys)).toBeUndefined();
  });

  it("leaves Space, Esc, arrows, Tab, Enter, Delete and all with ⌘ or Ctrl", () => {
    setSingleKeys(false);
    for (const key of [" ", "Escape", "ArrowLeft", "Tab", "Enter", "Delete", "Backspace"]) expect(send(key), key).toBe(true);
    expect(send("k", { metaKey: true })).toBe(true);
    expect(send("k", { ctrlKey: true })).toBe(true);
  });

  it("never stops typing: a field, or letters kept for a text that is opening", () => {
    setSingleKeys(false);
    const input = document.body.appendChild(document.createElement("input"));
    expect(send("v", {}, input)).toBe(true);
    const ahead = typeAhead(() => true);
    send("v");
    expect(ahead.stop().typed).toBe("v");
    ahead.stop();
    expect(send("v")).toBe(false);
  });

  it("lets an open menu find its item, and nothing else hear the letter", () => {
    setSingleKeys(false);
    const menu = document.body.appendChild(document.createElement("div"));
    menu.setAttribute("role", "menu");
    const item = menu.appendChild(document.createElement("button"));
    const inMenu: string[] = [];
    menu.addEventListener("keydown", (e) => inMenu.push(e.key));
    window.removeEventListener("keydown", hear, true);
    expect(send("m", {}, item)).toBe(false);
    expect(inMenu).toEqual(["m"]);
  });
});
