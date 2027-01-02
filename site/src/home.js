// The home page: a first screen of light, then a canvas with a sample app that really runs, which people can use, edit and
// prototype on, and a row of films. The logo docks in the bar on the way down.
import { sky } from "./sky.js";

const $ = (s, from = document) => from.querySelector(s);
const $$ = (s, from = document) => [...from.querySelectorAll(s)];
const root = document.documentElement;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
root.classList.add(still ? "still" : "moving");
// What moves by itself does so once in a visit.
const SEEN = "inspa-flown";
const seenBefore = (() => {
  try {
    return sessionStorage.getItem(SEEN) === "1";
  } catch {
    return false;
  }
})();
const remember = () => {
  try {
    sessionStorage.setItem(SEEN, "1");
  } catch {
    // Then it happens again on the next page load.
  }
};
const clamp = (n, low = 0, high = 1) => Math.max(low, Math.min(high, n));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * t * (t * (6 * t - 15) + 10);

const skies = [
  // Beside the heading the spiral opens to its right. On a phone it stays above the words.
  sky($(".top .sky"), () =>
    innerWidth > 900 ? { heart: [0.8, 0.76], calm: [-0.3, 0.1], reach: 0.62, melt: 0.3 } : { heart: [0.84, 0.8], calm: [0.5, 0.64], reach: 0.5, melt: 0.3 },
  ),
  sky($(".yours .sky"), () => ({ heart: [0.72, 0.86], calm: [0.2, 0.5], reach: 0.66 })),
];

const lockup = $(".lockup");
if (!still) document.body.append(lockup); // out of the first screen, which scrolls away
const spiral = $(".lockup .spiral"),
  place = $(".mark-place"),
  small = $(".bar-brand img");
const len = spiral.getTotalLength(),
  LW = Number(lockup.getAttribute("viewBox").split(" ")[2]);
const opened = performance.now();
function frame(now) {
  for (const draw of skies) draw(1.1 + (now - opened) * 0.00013 + scrollY * 0.0009);
  // The logo leaves the page for the bar while its spiral winds.
  const t = ease(clamp(scrollY / (innerHeight * 0.4)));
  const to = small.getBoundingClientRect(),
    from = { left: place.offsetLeft, top: place.offsetTop, width: place.offsetWidth };
  const w = mix(from.width, to.width, t);
  lockup.style.width = `${LW}px`;
  lockup.style.transform = `translate(${mix(from.left, to.left, t)}px, ${mix(from.top - scrollY * 0.4, to.top, t)}px) scale(${w / LW})`;
  root.classList.toggle("docked", t > 0.7);
  spiral.style.strokeDasharray = len;
  spiral.style.strokeDashoffset = len * (1 - ease(clamp((now - opened - 200) / 1100)) * (1 - Math.sin(Math.PI * t) * 0.8));
  requestAnimationFrame(frame);
}

// The sample is laid out as wide as a laptop and shown smaller. On a phone it gets a phone's width.
const box = $(".sample");
new ResizeObserver(() => {
  const scale = box.clientWidth > 620 ? box.clientWidth / 1280 : 1;
  Object.assign($("iframe", box).style, { width: `${box.clientWidth / scale}px`, height: `${box.clientHeight / scale}px`, transform: `scale(${scale})` });
}).observe(box);
if (!still) requestAnimationFrame(frame);
else for (const draw of skies) draw(1.1);

const stop = $(".belt-stop");
stop.addEventListener("click", () => {
  const stopped = $(".belts").classList.toggle("stopped");
  stop.setAttribute("aria-pressed", stopped);
  stop.textContent = stopped ? "Move the logos" : "Stop the logos";
});

// The panel. The sample answers with what is picked and the rule that draws it.
const sample = $("iframe");
const tool = $(".tool");
const LABEL = { "font-size": "Size", padding: "Padding", height: "Height", "border-radius": "Corners", color: "Color", background: "Color" };
const STEP = { "font-size": 4, padding: 4, height: 12, "border-radius": 6 };
const MOST = { "font-size": 160, padding: 64, height: 320, "border-radius": 120 };
const say = (message) => sample.contentWindow.postMessage({ inspa: true, ...message }, "*");
let editing = false;
let ready = false;
const hex = (value) => {
  const rgb = value.match(/\d+/g);
  return value.startsWith("rgb") && rgb
    ? `#${rgb
        .slice(0, 3)
        .map((n) => Number(n).toString(16).padStart(2, "0"))
        .join("")}`
    : value;
};

const IDEAS = {
  lanewise: "<b>Share board</b> does nothing in this app yet. Press it to try an idea.",
  dealfold: "<b>New deal</b> does nothing in this app yet. Press it to try an idea.",
  deskfern: "The customer's name does nothing in this app yet. Press it to try an idea.",
};
let name = "lanewise";
let trying = false;
let kept = false;
const tag = $(".try-head .tag");
function showIdea(words) {
  tag.textContent = trying && !kept ? "Prototype" : "In app";
  tag.classList.toggle("proto", trying && !kept);
  $(".try-keep").textContent = kept ? "Undo" : "Add to app";
  if (words) $(".try-say").innerHTML = words;
  say({ editing, trying: trying && !kept, kept });
}
function setMode(mode) {
  editing = mode === "edit";
  trying = mode === "try";
  for (const b of $$("[data-mode]", tool)) {
    const on = b.dataset.mode === mode;
    b.setAttribute("aria-expanded", on);
    b.nextElementSibling.hidden = !on;
  }
  showIdea(kept ? "It's part of the app now." : IDEAS[name]);
}
for (const b of $$("[data-mode]", tool))
  b.addEventListener("click", () => {
    setMode(b.dataset.mode);
    // On a phone the sample is above these, and what to press in it may have scrolled away.
    if (innerWidth <= 900) box.scrollIntoView({ behavior: still ? "instant" : "smooth" });
  });
$(".try-keep").addEventListener("click", () => {
  kept = !kept;
  showIdea(kept ? "It's part of the app now. Press it again, or take it back." : IDEAS[name]);
});
// The first time the sample comes into view, a cursor edits it: the title, then every card at once. Then it tries the
// prototype. Whoever touches the page takes over. The edits are real ones, so Undo takes them back.
const ghost = $(".ghost");
const DEMO = [
  { pick: ".board-title", prop: "font-size", to: [38, 42, 46, 50] },
  { pick: ".card", prop: "border-radius", to: [13, 16, 19, 22] },
  { pick: ".button", prop: "background", to: ["#173b36"] },
];
let demo = "waiting";
let found = null;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function endDemo() {
  if (demo === "over") return;
  demo = "over";
  ghost.classList.remove("in");
}
async function pointAt(what) {
  found = null;
  say({ find: what });
  await sleep(150);
  if (found) ghost.style.transform = `translate(${found[0] * 100}cqw, ${found[1] * 100}cqh)`;
  return found;
}
async function playDemo() {
  demo = "playing";
  remember();
  const on = () => demo === "playing";
  await sleep(500);
  if (!on()) return;
  ghost.classList.add("in");
  for (const { pick, prop, to } of DEMO) {
    if (!on() || !(await pointAt(pick))) return endDemo();
    await sleep(900);
    if (!on()) return;
    if (!editing) setMode("edit");
    say({ pick });
    await sleep(650);
    for (const value of to) {
      if (!on()) return;
      say({ set: [prop, typeof value === "number" ? `${value}px` : value] });
      await sleep(190);
    }
    await sleep(700);
    if (!on()) return;
  }
  setMode("try");
  await sleep(700);
  if (!on() || !(await pointAt(true))) return endDemo();
  await sleep(1100);
  if (on()) say({ press: true });
  endDemo();
}
let inView = false;
const mayPlay = () => {
  if (inView && ready && demo === "waiting") playDemo();
};
if (still || seenBefore) demo = "over";
else
  new IntersectionObserver(
    ([entry]) => {
      inView = entry.intersectionRatio >= 0.6;
      mayPlay();
    },
    { threshold: [0, 0.6] },
  ).observe($(".sample"));
for (const type of ["pointerdown", "keydown"]) tool.addEventListener(type, endDemo);

const TITLES = {
  lanewise: "Lanewise, a sample task board that really runs in this page",
  dealfold: "Dealfold, a sample sales pipeline that really runs in this page",
  deskfern: "Deskfern, a sample support desk that really runs in this page",
};
for (const b of $$("[data-sample]"))
  b.addEventListener("click", () => {
    for (const other of $$("[data-sample]")) other.setAttribute("aria-pressed", other === b);
    shownFor = "";
    name = b.dataset.sample;
    kept = false;
    $(".try-name").textContent = name[0].toUpperCase() + name.slice(1);
    sample.title = TITLES[b.dataset.sample];
    // Not through src: that would add a step to the browser's Back button.
    sample.contentWindow.location.replace(new URL(`samples/${b.dataset.sample}/index.html`, location.href));
  });
$(".tool-undo").addEventListener("click", () => say({ undo: true }));

const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
let shownFor = "";
function show({ picked, edits, paint }) {
  $(".tool-undo").disabled = edits === 0;
  $(".tool-undo").textContent = edits > 1 ? `Undo (${edits} changes)` : "Undo";
  const fields = $(".tool-fields");
  if (!picked) {
    shownFor = "";
    $(".tool-name").textContent = "Click something in the app";
    fields.replaceChildren();
    $(".tool-code").textContent = "";
    return;
  }
  const note = picked.shared > 1 ? `${picked.shared} of them, drawn by one rule` : picked.words ? "Double-click it to rewrite it" : picked.file;
  $(".tool-name").replaceChildren(picked.name, make("span", { textContent: note }));
  if (shownFor !== picked.selector) {
    shownFor = picked.selector;
    fields.replaceChildren(
      ...Object.keys(picked.props).map((prop) => {
        const label = make("span", { textContent: LABEL[prop] });
        const row = make("div");
        if (STEP[prop]) {
          const value = make("output");
          value.dataset.prop = prop;
          const step = (by) => () => say({ set: [prop, `${clamp(Number.parseInt(value.textContent, 10) + by * STEP[prop], 0, MOST[prop])}px`] });
          const less = make("button", { type: "button", textContent: "−", ariaLabel: `${LABEL[prop]}, less`, onclick: step(-1) });
          const more = make("button", { type: "button", textContent: "+", ariaLabel: `${LABEL[prop]}, more`, onclick: step(1) });
          row.append(label, make("div", { className: "num" }, less, value, more));
        } else {
          const dots = paint.map(([c, name]) => {
            const dot = make("button", { type: "button", ariaLabel: name, onclick: () => say({ set: [prop, c] }) });
            dot.style.setProperty("--c", c);
            dot.dataset.paint = c;
            dot.dataset.prop = prop;
            return dot;
          });
          row.append(label, make("div", { className: "dots" }, ...dots));
        }
        return row;
      }),
    );
  }
  for (const out of $$("output", fields)) out.textContent = Math.round(Number.parseFloat(picked.seen[out.dataset.prop]));
  for (const dot of $$("[data-paint]", fields)) dot.setAttribute("aria-pressed", hex(picked.seen[dot.dataset.prop]) === dot.dataset.paint);
  $(".tool-code").replaceChildren(
    `${picked.selector} {\n`,
    ...Object.entries(picked.props).map(([p, v]) => make("span", { className: picked.changed.includes(p) ? "add" : "", textContent: `  ${p}: ${hex(v)};\n` })),
    "}",
  );
}
addEventListener("message", ({ source, data }) => {
  if (source !== sample.contentWindow || !data?.inspa) return;
  if (data.wheel) scrollBy({ top: data.wheel, behavior: "instant" });
  if (data.touched) endDemo();
  if (data.opened && !kept) $(".try-say").textContent = "Made from the app's own parts and colors. It stays out of the app until you add it.";
  if (data.found) found = data.found;
  if (data.ready) {
    ready = true;
    showIdea(IDEAS[name]);
    mayPlay();
  }
  if ("edits" in data && editing) show(data);
});

// The films lie side by side on the canvas. At first all of them are in view, then the page moves in on the first one. When
// a film ends the next one comes, until someone picks one.
const strip = $(".strip");
const row = $(".row");
const takes = $$(".take");
const dock = $(".dock");
const goTo = (i) => strip.scrollTo({ left: takes[i].offsetLeft - (strip.clientWidth - takes[i].offsetWidth) / 2, behavior: still ? "instant" : "smooth" });
let now = 0;
let leading = !still;
const lead = () => {
  for (const t of takes) $("video", t).loop = !leading;
};
const takeOver = () => {
  leading = false;
  lead();
};
lead();
takes.forEach((take, i) => {
  dock.append(
    make("button", {
      type: "button",
      textContent: take.dataset.name,
      onclick: () => {
        takeOver();
        goTo(i);
      },
    }),
  );
  take.addEventListener("click", () => i !== now && goTo(i));
  $("video", take).addEventListener("ended", () => {
    if (i !== now) return;
    if (i === takes.length - 1) takeOver();
    goTo((i + 1) % takes.length);
  });
});
for (const type of ["pointerdown", "keydown"]) strip.addEventListener(type, takeOver);
strip.addEventListener("wheel", (event) => Math.abs(event.deltaX) > Math.abs(event.deltaY) && takeOver(), { passive: true });
const follow = () => {
  const middle = strip.scrollLeft + strip.clientWidth / 2;
  const far = (t) => Math.abs(t.offsetLeft + t.offsetWidth / 2 - middle);
  const next = takes.reduce((best, t, i) => (far(t) < far(takes[best]) ? i : best), 0);
  if (next !== now) $("video", takes[next]).currentTime = 0;
  now = next;
  [...dock.children].forEach((b, i) => b.setAttribute("aria-pressed", i === now));
  takes.forEach((t, i) => t.classList.toggle("on", i === now));
};
strip.addEventListener("scroll", follow, { passive: true });
follow();
if (!still && !seenBefore && innerWidth > 900) {
  strip.classList.add("far");
  row.style.setProperty("--far", (strip.clientWidth - 80) / row.scrollWidth);
  new IntersectionObserver(
    ([entry], watch) => {
      if (!entry.isIntersecting) return;
      watch.disconnect();
      setTimeout(() => strip.classList.remove("far"), 500);
    },
    { threshold: 0.55 },
  ).observe(strip);
}
