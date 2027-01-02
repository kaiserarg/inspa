// Lets the home page edit a sample, the way Inspa does: pick what is on the page, change the rule in app.css that draws it,
// and take it back. It really is the sample's own stylesheet that changes, so everything that shares a rule changes with
// it. It also opens the sample's prototype. The two pages only talk through messages.
import { PROTOTYPES, WINDOW_CSS } from "./prototypes.js";
import { SAMPLES } from "./rules.js";

/* global __SAMPLE__ -- vite.config.mjs puts the sample's name here */

const { rules: RULES, paint, first: FIRST } = SAMPLES[__SAMPLE__];
const anyRule = Object.keys(RULES).join(",");

const idea = PROTOTYPES[__SAMPLE__];

let editing = false;
let picked = null;
let selector = "";
const edits = [];

const box = document.createElement("div");
box.innerHTML = "<i></i><i></i><i></i><i></i><b></b>";
const hover = document.createElement("div");
const style = document.createElement("style");
style.textContent = `
.inspa-pick, .inspa-hover { position: fixed; left: 0; top: 0; z-index: 9; pointer-events: none; border: calc(2.5px * var(--iz, 1)) solid #2f5bff; transition: transform 140ms cubic-bezier(.2,.8,.2,1), width 140ms cubic-bezier(.2,.8,.2,1), height 140ms cubic-bezier(.2,.8,.2,1); }
.inspa-hover { border-width: calc(2px * var(--iz, 1)); transition: none; }
.inspa-pick[hidden], .inspa-hover[hidden] { display: none; }
.inspa-pick i { position: absolute; width: calc(14px * var(--iz, 1)); height: calc(14px * var(--iz, 1)); background: #fff; border: calc(2.5px * var(--iz, 1)) solid #2f5bff; border-radius: calc(2px * var(--iz, 1)); }
.inspa-pick i:nth-child(1) { left: calc(-8px * var(--iz, 1)); top: calc(-8px * var(--iz, 1)); } .inspa-pick i:nth-child(2) { right: calc(-8px * var(--iz, 1)); top: calc(-8px * var(--iz, 1)); }
.inspa-pick i:nth-child(3) { left: calc(-8px * var(--iz, 1)); bottom: calc(-8px * var(--iz, 1)); } .inspa-pick i:nth-child(4) { right: calc(-8px * var(--iz, 1)); bottom: calc(-8px * var(--iz, 1)); }
.inspa-pick b { position: absolute; left: -2.5px; bottom: 100%; margin-bottom: 10px; padding: 3px 10px; border-radius: 5px; background: #2f5bff; color: #fff; font: 600 16px/1.4 system-ui, sans-serif; white-space: nowrap; transform: scale(var(--iz, 1)); transform-origin: 0 100%; }
.inspa-pick.low b { bottom: auto; top: 100%; margin: 10px 0 0; transform-origin: 0 0; }
.inspa-pick.far b { left: auto; right: calc(-2.5px * var(--iz, 1)); transform-origin: 100% 100%; } .inspa-pick.far.low b { transform-origin: 100% 0; }
.inspa-editing, .inspa-editing * { cursor: default !important; }
@media (prefers-reduced-motion: reduce) { .inspa-pick { transition: none; } }${WINDOW_CSS}`;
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
  box.classList.toggle("far", picked.getBoundingClientRect().right > innerWidth - 320 && picked.getBoundingClientRect().left > innerWidth / 2);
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
  if (!(last?.selector === selector && last.prop === prop)) {
    edits.push({ selector, prop, before: rule.style.getPropertyValue(prop) });
    tell({ step: true });
  }
  rule.style.setProperty(prop, value);
  tell({ did: [selector, prop, value] });
  report();
}
function undo() {
  const last = edits.pop();
  if (!last) return;
  if (last.prop) {
    const rule = ruleOf(last.selector);
    if (last.before) rule.style.setProperty(last.prop, last.before);
    else rule.style.removeProperty(last.prop);
    tell({ did: [last.selector, last.prop, last.before] });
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
      if (words !== before) {
        edits.push({ node, before, selector });
        tell({ step: true });
      }
      report();
    },
    { once: true },
  );
}

// The prototype: `trying` marks what to press, `kept` means the idea was added to the app and works there.
let trying = false;
let kept = false;
let over = null;
function closeWindow() {
  over?.remove();
  over = null;
}
function openWindow(from) {
  closeWindow();
  over = document.createElement("div");
  over.className = "try-over";
  over.innerHTML = `<section class="try-window" role="dialog">${idea.window}</section>`;
  idea.fill?.(over, from);
  const heading = over.querySelector("h1");
  over.firstElementChild.setAttribute("aria-label", heading.textContent);
  over.addEventListener("click", (event) => {
    if (event.target === over || event.target.closest("button")) closeWindow();
  });
  document.body.append(over);
  tell({ opened: true });
}
// React draws the page anew when someone moves through the app, so the mark is set again after every change.
const mark = () => {
  for (const el of document.querySelectorAll(idea.opens)) el.classList.toggle("try-spot", trying || kept);
};
new MutationObserver(mark).observe(document.body, { childList: true, subtree: true });
addEventListener("keydown", (event) => event.key === "Escape" && closeWindow());

addEventListener(
  "click",
  (event) => {
    tell({ touched: true });
    const from = !editing && (trying || kept) && event.target.closest?.(idea.opens);
    if (from) openWindow(from);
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
    if (editing && data.first && !picked?.isConnected) {
      const first = document.querySelector(FIRST);
      if (first && keyOf(first)) pick(first);
    }
    report();
  }
  if ("trying" in data) {
    trying = data.trying;
    kept = data.kept;
    document.documentElement.classList.toggle("trying", trying);
    closeWindow();
    mark();
  }
  if (data.press) {
    const from = document.querySelector(idea.opens);
    if (from) openWindow(from);
  }
  // Where a thing is, in parts of the page, for the cursor that shows how editing goes.
  if (data.find) {
    const r = document.querySelector(data.find === true ? idea.opens : data.find)?.getBoundingClientRect();
    if (r) tell({ found: [(r.left + Math.min(r.width / 2, 90)) / innerWidth, (r.top + Math.min(r.height / 2, 40)) / innerHeight] });
  }
  if (data.pick) {
    const el = document.querySelector(data.pick);
    if (el && keyOf(el)) pick(el);
  }
  if (data.set) set(data.set[0], data.set[1]);
  if (data.undo) undo();
  // The same app shows several of its pages at once: what one changed, the others take over.
  if (data.same) {
    const [key, prop, value] = data.same;
    ruleOf(key)?.style.setProperty(prop, value);
  }
  if (data.token) document.documentElement.style.setProperty(...data.token);
  if (data.drop) {
    picked = null;
    box.hidden = true;
  }
  if (data.zoom) document.documentElement.style.setProperty("--iz", Math.max(1, 0.8 / data.zoom));
});
const ready = () => (document.querySelector(".page") ? tell({ ready: true }) : requestAnimationFrame(ready));
ready();
