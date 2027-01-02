// The home page: a first screen of light, then a box with a canvas in it. Scrolling flies from page to page on the canvas,
// the logo docks in the bar, and a panel edits the sample app that runs in the box. The flight happens once in a visit:
// after it, the same pages lie under each other and scroll like any page.
import { sky } from "./sky.js";

const $ = (s, from = document) => from.querySelector(s);
const $$ = (s, from = document) => [...from.querySelectorAll(s)];
const root = document.documentElement;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
root.classList.add(still ? "still" : "moving");
const FLOWN = "inspa-flown";
const flownBefore = () => {
  try {
    return sessionStorage.getItem(FLOWN) === "1";
  } catch {
    return false;
  }
};
let flat = still || flownBefore();
const clamp = (n, low = 0, high = 1) => Math.max(low, Math.min(high, n));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * t * (t * (6 * t - 15) + 10);

let last = "",
  rest = 0;
const fly = $(".fly"),
  pin = $(".box"),
  world = $(".world"),
  spots = $$(".spot"),
  panel = $(".tool"),
  mini = $(".mini");
// Where each page lies on the canvas, in screens.
const AT = { sample: [0, 0], slop: [1.45, 0], hand: [2.75, 0], ask: [2.75, 1.36], three: [1.45, 1.36], pr: [0.15, 1.36] };
const key = (el) => el.className.match(/s-(\w+)/)[1];
let W = 0,
  H = 0,
  stops = [],
  total = 0;
function measure() {
  W = pin.clientWidth;
  H = pin.clientHeight;
  const narrow = innerWidth <= 900;
  for (const el of spots) {
    const [x, y] = AT[key(el)];
    el.style.left = `${x * W}px`;
    el.style.top = `${y * H}px`;
  }
  const mid = (k, z = 1, dx = 0, dy = 0) => ({ k, x: AT[k][0] * W + W / 2 + dx, y: AT[k][1] * H + H / 2 + dy, z });
  // The sample starts as a page on the canvas, with a heading above it and the panel beside or below it.
  const [head, side, foot] = narrow ? [92, 0, 142] : [84, 372, 40];
  const out = Math.min((W - side - (narrow ? 32 : 40)) / W, (H - head - foot) / H);
  const middle = { x: narrow ? W / 2 : 32 + (out * W) / 2, y: head + (H - head - foot) / 2 };
  const plan = [
    [{ ...mid("sample", out, (W / 2 - middle.x) / out, (H / 2 - middle.y) / out), framed: 1 }, 0, 0.9],
    [mid("slop"), 0.85, 0.8],
    [mid("hand"), 0.8, 0.6],
    [mid("ask"), 0.8, 0.6],
    [mid("three"), 0.8, 0.6],
    [mid("pr"), 0.8, 0.6],
    [{ k: "all", x: 1.875 * W, y: 1.18 * H, z: 1 / 4 }, 0.7, 0.3],
  ];
  let at = 0;
  stops = plan.map(([s, go, stay]) => {
    at += go * H;
    const from = at;
    at += stay * H;
    return { ...s, from, to: at };
  });
  total = at;
  fly.style.height = flat ? "" : `${total + pin.parentElement.offsetHeight}px`;
  const sample = $(".sample"),
    frame = $("iframe"),
    scale = sample.clientWidth > 620 ? sample.clientWidth / 1280 : 1;
  frame.style.width = `${sample.clientWidth / scale}px`;
  frame.style.height = `${sample.clientHeight / scale}px`;
  frame.style.transform = `scale(${scale})`;
  // The lines from page to page
  const a = (k, fx, fy) => [(AT[k][0] + fx) * W, (AT[k][1] + fy) * H];
  const line = ([x1, y1], [x2, y2]) => {
    const n = Math.atan2(y2 - y1, x2 - x1) * 57.3;
    return `<path d="M${x1} ${y1}L${x2} ${y2}"/><path class="tip" transform="translate(${x2} ${y2}) rotate(${n})" d="M10 0L-10 -11V11Z"/>`;
  };
  const right = (from, to) => line(a(from, 1.03, 0.5), a(to, -0.02, 0.5));
  const left = (from, to) => line(a(from, -0.02, 0.5), a(to, 1.02, 0.5));
  const down = (from, to) => line(a(from, 0.5, 1.04), a(to, 0.5, 0));
  $(".lines").innerHTML = right("sample", "slop") + right("slop", "hand") + down("hand", "ask") + left("ask", "three") + left("three", "pr");
  const s = 130 / (3.75 * W);
  mini.innerHTML = `<div style="height:${2.36 * H * s}px">${spots
    .map((el) => {
      const [x, y] = AT[key(el)];
      return `<a href="#${key(el)}" data-go="${key(el)}" aria-label="${el.dataset.name}" title="${el.dataset.name}" style="left:${x * W * s}px;top:${y * H * s}px;width:${W * s}px;height:${H * s}px"></a>`;
    })
    .join("")}<i></i></div>`;
  mini.s = s;
}
const topOf = () => fly.getBoundingClientRect().top + scrollY;
const goTo = (k, behavior = "smooth") => {
  if (flat) {
    $(`.s-${k}`).scrollIntoView({ behavior: still ? "instant" : behavior });
    return;
  }
  const s = stops.filter((q) => q.k === k).at(-1);
  scrollTo({ top: topOf() + mix(s.from, s.to, 0.3), behavior });
};
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-go]");
  if (!a) return;
  e.preventDefault();
  goTo(a.dataset.go);
});

world.addEventListener("focusin", (e) => {
  pin.scrollTop = pin.scrollLeft = 0;
  const spot = e.target.closest(".spot");
  if (!flat && spot && e.target.matches(":focus-visible") && !e.target.isContentEditable) goTo(key(spot));
});
// Tabbing into the sample tells this page nothing but that it lost the focus.
addEventListener("blur", () => {
  const { activeElement } = document;
  if (flat || activeElement?.tagName !== "IFRAME") return;
  const { left, right, top, bottom } = activeElement.getBoundingClientRect();
  if (right < 0 || left > W || bottom < 0 || top > H) goTo("sample");
});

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
const slop = $(".slop");
function flight() {
  const s = clamp(scrollY - topOf(), 0, total);
  let i = stops.findIndex((q) => s <= q.to);
  if (i < 0) i = stops.length - 1;
  const b = stops[i],
    a = stops[i - 1] ?? b;
  const p = s >= b.from ? 1 : ease(clamp((s - a.to) / (b.from - a.to)));
  const far = a.k !== b.k && a.k !== "all" && b.k !== "all" && !a.framed;
  const z = a.z ** (1 - p) * b.z ** p * (1 - (far ? 0.42 : 0) * Math.sin(Math.PI * p));
  // Zooming and travelling share one curve on the screen, so the way in never swings past its target.
  const q = a.z === b.z ? p : (1 / a.z - 1 / z) / (1 / a.z - 1 / b.z);
  const x = mix(a.x, b.x, far ? p : clamp(q)),
    y = mix(a.y, b.y, far ? p : clamp(q));
  const state = [x, y, z].map((n) => n.toFixed(3)).join();
  if (state !== last) {
    last = state;
    rest = 0;
    world.style.willChange = "transform";
    const tx = W / 2 - x * z,
      ty = H / 2 - y * z;
    world.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
    let d = 26 * z;
    while (d < 15) d *= 2;
    pin.style.setProperty("--ds", `${d}px`);
    pin.style.setProperty("--dx", `${tx % d}px`);
    pin.style.setProperty("--dy", `${ty % d}px`);
    const framed = clamp(mix(a.framed ?? 0, b.framed ?? 0, p) * 1.6);
    world.style.setProperty("--framed", framed);
    panel.classList.toggle("in", framed > 0.98);
    // Until then a wheel or a finger on the sample scrolls this page.
    $("iframe").style.pointerEvents = framed > 0.98 ? "" : "none";
    mini.classList.toggle("in", i > 0 && i < stops.length - 1);
    const m = mini.s,
      box = $("i", mini);
    Object.assign(box.style, { left: `${(x - W / z / 2) * m}px`, top: `${(y - H / z / 2) * m}px`, width: `${(W / z) * m}px`, height: `${(H / z) * m}px` });
    const on = p > 0.5 ? b.k : a.k;
    for (const l of $$("a", mini)) l.classList.toggle("on", l.dataset.go === on);
  } else if (++rest === 6) world.style.willChange = "";
  // The scribble is drawn as the page comes near and while it is read.
  const at = stops.find((q) => q.k === "slop");
  slop.style.setProperty("--drawn", clamp((s - at.from + H * 0.12) / (H * 0.6)));
}
function frame(now) {
  if (!flat) flight();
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

new ResizeObserver(() => {
  measure();
  last = "";
}).observe(pin);
measure();
// Lays the pages out under each other. What is on the screen stays where it is.
function land() {
  const after = $(".works");
  const before = after.getBoundingClientRect().top;
  flat = true;
  root.classList.add("flat");
  $(".s-sample").append(panel);
  world.style.willChange = "";
  slop.style.removeProperty("--drawn");
  $("iframe").style.pointerEvents = "";
  measure();
  scrollBy({ top: after.getBoundingClientRect().top - before, behavior: "instant" });
}
if (flat) land();
else {
  const over = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting || entry.boundingClientRect.top > 0) return;
    over.disconnect();
    try {
      sessionStorage.setItem(FLOWN, "1");
    } catch {
      // Then it happens again on the next page load.
    }
    land();
  });
  over.observe(fly);
}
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

function setMode(on) {
  editing = on;
  for (const b of $$("[data-mode]", tool)) b.setAttribute("aria-pressed", (b.dataset.mode === "edit") === on);
  $(".tool-edit", tool).hidden = !on;
  tool.classList.toggle("editing", on);
  say({ editing: on });
}
for (const b of $$("[data-mode]", tool)) b.addEventListener("click", () => setMode(b.dataset.mode === "edit"));
// The first time the sample comes into view, a cursor edits it: the title, then every card at once. Whoever touches the
// page takes over. The edits are real ones, so Undo takes them back.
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
  $(".tool-say", tool).textContent = "Your turn. Click anything in the app, or try another one.";
}
async function playDemo() {
  demo = "playing";
  const on = () => demo === "playing";
  await sleep(500);
  if (!on()) return;
  ghost.classList.add("in");
  for (const { pick, prop, to } of DEMO) {
    found = null;
    say({ find: pick });
    await sleep(150);
    if (!on()) return;
    if (!found) break;
    ghost.style.transform = `translate(${found[0] * 100}cqw, ${found[1] * 100}cqh)`;
    await sleep(900);
    if (!on()) return;
    if (!editing) setMode(true);
    say({ pick });
    await sleep(650);
    for (const value of to) {
      if (!on()) return;
      say({ set: [prop, typeof value === "number" ? `${value}px` : value] });
      await sleep(190);
    }
    await sleep(900);
    if (!on()) return;
  }
  endDemo();
}
let inView = false;
const mayPlay = () => {
  if (inView && ready && demo === "waiting") playDemo();
};
if (still || flownBefore()) demo = "over";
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
for (const b of $$("[data-sample]", tool))
  b.addEventListener("click", () => {
    for (const other of $$("[data-sample]", tool)) other.setAttribute("aria-pressed", other === b);
    shownFor = "";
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
  if (data.found) found = data.found;
  if (data.ready) {
    ready = true;
    say({ editing });
    mayPlay();
  }
  if ("edits" in data && editing) show(data);
});
