// Lets the home page edit a sample, the way Inspa does: pick what is on the page, change the rule in app.css that draws it,
// and take it back. It really is the sample's own stylesheet that changes, so everything that shares a rule changes with
// it. The two pages only talk through messages.
import { SAMPLES } from "./rules.js";

/* global __SAMPLE__ -- vite.config.mjs puts the sample's name here */

const { rules: RULES, paint, first: FIRST } = SAMPLES[__SAMPLE__];
const anyRule = Object.keys(RULES).join(",");

let editing = false;
let picked = null;
let selector = "";
const edits = [];

const box = document.createElement("div");
box.innerHTML = "<i></i><i></i><i></i><i></i><b></b>";
const hover = document.createElement("div");
const style = document.createElement("style");
style.textContent = `
.inspa-pick, .inspa-hover { position: fixed; left: 0; top: 0; z-index: 9; pointer-events: none; border: 2.5px solid #2f5bff; transition: transform 140ms cubic-bezier(.2,.8,.2,1), width 140ms cubic-bezier(.2,.8,.2,1), height 140ms cubic-bezier(.2,.8,.2,1); }
.inspa-hover { border-width: 2px; transition: none; }
.inspa-pick[hidden], .inspa-hover[hidden] { display: none; }
.inspa-pick i { position: absolute; width: 14px; height: 14px; background: #fff; border: 2.5px solid #2f5bff; border-radius: 2px; }
.inspa-pick i:nth-child(1) { left: -8px; top: -8px; } .inspa-pick i:nth-child(2) { right: -8px; top: -8px; }
.inspa-pick i:nth-child(3) { left: -8px; bottom: -8px; } .inspa-pick i:nth-child(4) { right: -8px; bottom: -8px; }
.inspa-pick b { position: absolute; left: -2.5px; bottom: 100%; margin-bottom: 10px; padding: 3px 10px; border-radius: 5px; background: #2f5bff; color: #fff; font: 600 16px/1.4 system-ui, sans-serif; white-space: nowrap; }
.inspa-pick.low b { bottom: auto; top: 100%; margin: 10px 0 0; }
.inspa-editing, .inspa-editing * { cursor: default !important; }
@media (prefers-reduced-motion: reduce) { .inspa-pick { transition: none; } }`;
document.head.append(style);
for (const [el, name] of [
  [box, "inspa-pick"],
  [hover, "inspa-hover"],
]) {
  el.className = name;
  el.hidden = true;
  document.body.append(el);
}

const ruleOf = (key) => {
  const wanted = RULES[key].rule ?? key;
  for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) if (rule.selectorText === wanted) return rule;
  return null;
};
const keyOf = (el) => Object.keys(RULES).find((key) => el.matches(key));
const place = (frame, el) => {
  const r = el.getBoundingClientRect();
  frame.style.width = `${r.width}px`;
  frame.style.height = `${r.height}px`;
  frame.style.transform = `translate(${r.left}px, ${r.top}px)`;
};
const tell = (message) => parent.postMessage({ inspa: true, ...message }, "*");

function report() {
  if (picked && !picked.isConnected) picked = document.querySelector(selector);
  box.hidden = !editing || !picked;
  if (!picked) {
    tell({ picked: null, edits: edits.length });
    return;
  }
  const info = RULES[selector];
  place(box, picked);
  // At the top of the sample there is no room for the name above it.
  box.classList.toggle("low", picked.getBoundingClientRect().top < 48);
  box.querySelector("b").textContent = info.name;
  const rule = ruleOf(selector);
  const seen = getComputedStyle(picked);
  const changed = new Set(edits.filter((e) => e.selector === selector && e.prop).map((e) => e.prop));
  tell({
    edits: edits.length,
    paint,
    picked: {
      name: info.name,
      file: info.file,
      selector: info.rule ?? selector,
      words: info.words === true,
      props: Object.fromEntries(info.props.map((p) => [p, rule.style.getPropertyValue(p) || seen.getPropertyValue(p)])),
      // What a rule like var(--radius) comes to, for the fields that count in pixels.
      seen: Object.fromEntries(info.props.map((p) => [p, seen.getPropertyValue(p)])),
      changed: [...changed],
      shared: document.querySelectorAll(selector).length,
    },
  });
}
function pick(el) {
  picked = el;
  selector = keyOf(el);
  hover.hidden = true;
  report();
}
function set(prop, value) {
  if (!picked) return;
  const rule = ruleOf(selector);
  const last = edits.at(-1);
  if (!(last?.selector === selector && last.prop === prop)) edits.push({ selector, prop, before: rule.style.getPropertyValue(prop) });
  rule.style.setProperty(prop, value);
  report();
}
function undo() {
  const last = edits.pop();
  if (!last) return;
  if (last.prop) {
    const rule = ruleOf(last.selector);
    if (last.before) rule.style.setProperty(last.prop, last.before);
    else rule.style.removeProperty(last.prop);
  } else last.node.data = last.before;
  report();
}
function rewrite(el) {
  const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.data.trim());
  if (!node) return;
  const before = node.data;
  el.contentEditable = "plaintext-only";
  if (!el.isContentEditable) el.contentEditable = "true";
  el.focus({ preventScroll: true });
  getSelection().selectAllChildren(el);
  const follow = () => place(box, el);
  const keys = (event) => {
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      el.blur();
    }
  };
  el.addEventListener("input", follow);
  el.addEventListener("keydown", keys);
  el.addEventListener(
    "blur",
    () => {
      const words = el.textContent.trim() || before;
      el.removeAttribute("contenteditable");
      el.removeEventListener("input", follow);
      el.removeEventListener("keydown", keys);
      // React keeps the text node it made: put the words back into that one.
      node.data = words;
      el.replaceChildren(node);
      if (words !== before) edits.push({ node, before, selector });
      report();
    },
    { once: true },
  );
}

addEventListener(
  "click",
  (event) => {
    tell({ touched: true });
    if (!editing || event.target.isContentEditable) return;
    event.preventDefault();
    event.stopPropagation();
    const el = event.target.closest?.(anyRule);
    if (el) pick(el);
  },
  true,
);
addEventListener(
  "dblclick",
  (event) => {
    const el = event.target.closest?.(anyRule);
    if (editing && el && RULES[keyOf(el)].words) rewrite(el);
  },
  true,
);
addEventListener("pointermove", (event) => {
  const el = editing && event.target.closest?.(anyRule);
  hover.hidden = !el || el === picked;
  if (el) place(hover, el);
});
document.documentElement.addEventListener("pointerleave", () => {
  hover.hidden = true;
});
// The wheel always moves the page around the sample, so nobody gets stuck in it.
addEventListener(
  "wheel",
  (event) => {
    if (event.ctrlKey) return;
    event.preventDefault();
    tell({ wheel: event.deltaY * (event.deltaMode === 1 ? 24 : 1) });
  },
  { passive: false },
);
for (const type of ["scroll", "resize"]) addEventListener(type, () => picked && place(box, picked), { passive: true });
new ResizeObserver(() => picked && report()).observe(document.body);

addEventListener("message", ({ source, data }) => {
  if (source !== parent || !data?.inspa) return;
  if ("editing" in data) {
    editing = data.editing;
    document.documentElement.classList.toggle("inspa-editing", editing);
    hover.hidden = true;
    if (editing && !picked?.isConnected) {
      const first = document.querySelector(FIRST);
      if (first && keyOf(first)) pick(first);
    }
    report();
  }
  // Where a thing is, in parts of the page, for the cursor that shows how editing goes.
  if (data.find) {
    const r = document.querySelector(data.find)?.getBoundingClientRect();
    if (r) tell({ found: [(r.left + Math.min(r.width / 2, 90)) / innerWidth, (r.top + Math.min(r.height / 2, 40)) / innerHeight] });
  }
  if (data.pick) {
    const el = document.querySelector(data.pick);
    if (el && keyOf(el)) pick(el);
  }
  if (data.set) set(data.set[0], data.set[1]);
  if (data.undo) undo();
});
const ready = () => (document.querySelector(".page") ? tell({ ready: true }) : requestAnimationFrame(ready));
ready();
