// The home page: a first screen of light, then a small working Inspa with the live pages of a sample app, the films, and the
// list of everything it does. The logo docks in the bar on the way down.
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
  sky($(".send .sky"), () => ({ heart: [0.86, 0.8], calm: [0.42, 0.68], reach: 0.5 })),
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

if (!still) requestAnimationFrame(frame);
else for (const draw of skies) draw(1.1);

const stop = $(".belt-stop");
stop.addEventListener("click", () => {
  const stopped = $(".belts").classList.toggle("stopped");
  stop.setAttribute("aria-pressed", stopped);
  stop.textContent = stopped ? "Move the logos" : "Stop the logos";
});

const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The small Inspa: the pages of a sample app on a canvas, each running in a frame of its own. They show one app, so what is
// changed on one page is passed on to the others.
const APPS = {
  lanewise: {
    name: "Lanewise",
    what: "a sample task board",
    pages: [
      ["/", "Board"],
      ["/my-tasks", "My tasks"],
      ["/reports", "Reports"],
      ["/timeline", "Timeline"],
      ["/team", "Team"],
      ["/activity", "Activity"],
    ],
    tokens: [
      ["--pine", "#173b36", "Pine"],
      ["--coral", "#f2542d", "Coral"],
      ["--paper", "#fbfaf7", "Paper"],
    ],
    idea: "<b>Share board</b> does nothing in this app yet. Press it to try an idea.",
  },
  dealfold: {
    name: "Dealfold",
    what: "a sample sales pipeline",
    pages: [
      ["/", "Pipeline"],
      ["/companies", "Companies"],
      ["/company", "Company"],
      ["/forecast", "Forecast"],
    ],
    tokens: [
      ["--navy", "#12314a", "Navy"],
      ["--mint", "#bdebd2", "Mint"],
      ["--ground", "#e9eff3", "Mist"],
    ],
    idea: "<b>New deal</b> does nothing in this app yet. Press it to try an idea.",
  },
  deskfern: {
    name: "Deskfern",
    what: "a sample support desk",
    pages: [
      ["/", "Inbox"],
      ["/customers", "Customers"],
      ["/week", "Week"],
      ["/articles", "Articles"],
    ],
    tokens: [
      ["--berry", "#7d1d46", "Berry"],
      ["--blush", "#f8e3e6", "Blush"],
      ["--paper", "#fffdfb", "Paper"],
    ],
    idea: "The customer's name does nothing in this app yet. Press it to try an idea.",
  },
};
const HINTS = {
  use: "Press a page to open it. Drag to move the canvas.",
  edit: "Press anything on a page, or a color to change it on all of them.",
  draw: "Draw on the pages. In Inspa your AI sees what you circled.",
  comment: "Press a page to leave a comment on it.",
  try: "",
};
const LABEL = { "font-size": "Size", padding: "Padding", height: "Height", "border-radius": "Corners", color: "Color", background: "Color" };
const STEP = { "font-size": 4, padding: 4, height: 12, "border-radius": 6 };
const MOST = { "font-size": 160, padding: 64, height: 320, "border-radius": 120 };
const SIZES = { desktop: [1280, 800], phone: [390, 844] };

const stage = $(".stage");
const world = $(".world");
const glass = $(".glass");
const panel = $(".panel");
const ink = $(".sketch");
const pins = $(".pins");
const ghost = $(".ghost");
const narrow = matchMedia("(max-width: 900px)");
let app = "lanewise";
let size = narrow.matches ? "phone" : "desktop";
let tool = "use";
let pages = [];
let open = null;
let kept = false;
let view = { x: 0, y: 0, z: 0.3 };
let touched = still || seenBefore;
const log = []; // one Undo for everything that was done here
const done = (undo) => {
  log.push(undo);
  $(".undo").disabled = false;
};
const say = (to, message) => to?.frame.contentWindow?.postMessage({ inspa: true, ...message }, "*");
const sayAll = (message, but) => {
  for (const page of pages) if (page !== but) say(page, message);
};

function draw(moving) {
  world.classList.toggle("moving", !!moving && !still);
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
  stage.style.setProperty("--k", 1 / view.z);
  let d = 26 * (view.z / 0.3);
  while (d > 40) d /= 2;
  while (d < 18) d *= 2;
  stage.style.backgroundSize = `${d}px ${d}px`;
  stage.style.backgroundPosition = `${view.x}px ${view.y}px`;
  $(".isle-zoom output").textContent = `${Math.round(view.z * 100)}%`;
}
const settle = () => sayAll({ zoom: view.z });
const room = () => {
  const side = !narrow.matches && !panel.hidden ? 340 : 24;
  return { left: 24, top: narrow.matches ? 116 : 84, right: side, bottom: narrow.matches ? (panel.hidden ? 96 : panel.offsetHeight + 84) : 136 };
};
function fit({ x, y, w, h }, most = 1) {
  const r = room();
  const [W, H] = [stage.clientWidth - r.left - r.right, stage.clientHeight - r.top - r.bottom];
  const z = Math.min(W / w, H / h, most);
  view = { z, x: r.left + (W - w * z) / 2 - x * z, y: r.top + (H - h * z) / 2 - y * z };
  draw(true);
  settle();
}
function layOut() {
  const [w, h] = SIZES[size];
  const across = size === "phone" ? (narrow.matches ? 3 : pages.length) : pages.length > 4 ? 3 : 2;
  pages.forEach((page, i) => {
    Object.assign(page, { x: (i % across) * (w + (size === "phone" ? 70 : 110)), y: Math.floor(i / across) * (h + 190), w, h });
    Object.assign(page.box.style, { left: `${page.x}px`, top: `${page.y}px`, width: `${w}px`, height: `${h}px` });
  });
}
function look() {
  if (open) fit(open);
  else {
    const last = Math.max(...pages.map((p) => p.x + p.w));
    const low = Math.max(...pages.map((p) => p.y + p.h));
    fit({ x: 0, y: -60, w: last, h: low + 60 });
  }
  $(".to-all").disabled = !open;
  for (const page of pages) page.box.classList.toggle("open", page === open);
}
function show(page) {
  open = page;
  look();
}
function setSize(to) {
  size = to;
  for (const b of $$("[data-size]")) b.setAttribute("aria-pressed", b.dataset.size === to);
  layOut();
  look();
}
function load(name) {
  app = name;
  open = null;
  kept = false;
  log.length = 0;
  $(".undo").disabled = true;
  for (const b of $$("[data-sample]")) b.setAttribute("aria-pressed", b.dataset.sample === name);
  for (const page of pages) page.box.remove();
  ink.replaceChildren();
  pins.replaceChildren();
  const { pages: list, name: title, what, tokens } = APPS[name];
  pages = list.map(([route, label]) => {
    const frame = make("iframe", {
      src: `samples/${name}/index.html#${route}`,
      title: `${label}, in ${title}, ${what} that really runs in this page`,
      tabIndex: -1,
    });
    const cover = make("button", { type: "button", className: "cover", ariaLabel: `Open ${label}` });
    const box = make(
      "div",
      { className: "page-box" },
      make("p", { textContent: label }, make("span", { className: "tag", textContent: "In app" })),
      frame,
      cover,
    );
    const page = { frame, box, label };
    cover.addEventListener("click", () => {
      if (!dragged) show(page);
    });
    world.prepend(box);
    return page;
  });
  world.prepend(...pages.map((p) => p.box)); // in reading order
  $(".tokens").replaceChildren(
    ...tokens.map(([token, value, label]) => {
      const input = make("input", { type: "color", value });
      input.dataset.token = token;
      let before = value;
      input.addEventListener("input", () => sayAll({ token: [token, input.value] }));
      input.addEventListener("change", () => {
        const was = before;
        before = input.value;
        done(() => {
          before = input.value = was;
          sayAll({ token: [token, was] });
        });
      });
      return make("label", {}, input, label);
    }),
  );
  showPicked({ picked: null });
  layOut();
  look();
  showIdea();
}
function setTool(to) {
  tool = to;
  stage.dataset.tool = to;
  for (const b of $$("[data-tool]", stage)) b.setAttribute("aria-pressed", b.dataset.tool === to);
  panel.hidden = !["edit", "try"].includes(to);
  $(".hint").textContent = HINTS[to];
  for (const page of pages) page.frame.tabIndex = ["edit", "try"].includes(to) ? 0 : -1;
  sayAll({ editing: to === "edit", trying: to === "try" && !kept, kept });
  if (to === "try") show(pages[0]);
  else look();
  showIdea();
}
function showIdea(words) {
  const trying = tool === "try" && !kept;
  const tag = $(".tag", pages[0].box);
  tag.textContent = trying ? "Prototype" : "In app";
  tag.classList.toggle("proto", trying);
  $(".try-keep").textContent = kept ? "Take it out" : "Add to app";
  $(".try-say").innerHTML = words ?? (kept ? "It's part of the app now. It works with every tool." : APPS[app].idea);
}
$(".try-keep").addEventListener("click", () => {
  kept = !kept;
  sayAll({ trying: tool === "try" && !kept, kept });
  showIdea();
});
for (const b of $$("[data-tool]", stage)) b.addEventListener("click", () => setTool(b.dataset.tool));
for (const b of $$("[data-size]")) b.addEventListener("click", () => setSize(b.dataset.size));
for (const b of $$("[data-sample]"))
  b.addEventListener("click", () => {
    load(b.dataset.sample);
    setTool(tool === "try" ? "try" : tool);
  });
$(".to-all").addEventListener("click", () => show(null));
$(".undo").addEventListener("click", () => {
  log.pop()?.();
  $(".undo").disabled = log.length === 0;
});

function zoomAt(by, x = stage.clientWidth / 2, y = stage.clientHeight / 2, moving = false) {
  const z = clamp(view.z * by, 0.08, 2);
  view = { z, x: x - ((x - view.x) * z) / view.z, y: y - ((y - view.y) * z) / view.z };
  draw(moving);
  settle();
}
$(".in").addEventListener("click", () => zoomAt(1.35, undefined, undefined, true));
$(".out").addEventListener("click", () => zoomAt(1 / 1.35, undefined, undefined, true));
stage.addEventListener(
  "wheel",
  (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const r = stage.getBoundingClientRect();
    zoomAt(Math.exp(-event.deltaY * 0.01), event.clientX - r.left, event.clientY - r.top);
  },
  { passive: false },
);

// Dragging moves the canvas. With Draw in hand it draws, and with Comment a press leaves a pin.
const COLOR = "#f2542d";
let dragged = false;
const at = (event) => {
  const r = stage.getBoundingClientRect();
  return [(event.clientX - r.left - view.x) / view.z, (event.clientY - r.top - view.y) / view.z];
};
stage.addEventListener("pointerdown", (event) => {
  dragged = false;
  if (event.button || event.target.closest(".isle, .panel, .dock, .pin")) return;
  if (tool === "comment") return;
  const from = [event.clientX, event.clientY];
  const began = { ...view };
  let line = null;
  let d = "";
  if (tool === "draw") {
    line = document.createElementNS("http://www.w3.org/2000/svg", "path");
    line.setAttribute("stroke", COLOR);
    line.setAttribute("stroke-width", 4 / view.z);
    d = `M${at(event).join(" ")}`;
    ink.append(line);
    event.preventDefault();
  }
  const move = (e) => {
    if (line) {
      d += `L${at(e)
        .map((n) => n.toFixed(1))
        .join(" ")}`;
      line.setAttribute("d", d);
      dragged = true;
      return;
    }
    const [dx, dy] = [e.clientX - from[0], e.clientY - from[1]];
    if (!dragged && Math.hypot(dx, dy) < 5) return;
    dragged = true;
    stage.classList.add("dragging");
    view = { z: began.z, x: began.x + dx, y: began.y + dy };
    draw();
  };
  const up = () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
    stage.classList.remove("dragging");
    if (!line) return;
    if (dragged) done(() => line.remove());
    else line.remove();
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
});
glass.addEventListener("click", (event) => {
  if (tool !== "comment") return;
  const [x, y] = at(event);
  const words = make("input", { ariaLabel: "Your comment", placeholder: "Say something", maxLength: 80 });
  const pin = make("form", { className: "pin" }, make("i", { textContent: pins.childElementCount + 1 }), words);
  Object.assign(pin.style, { left: `${x}px`, top: `${y}px` });
  const close = () => {
    if (!pin.isConnected || words.readOnly) return;
    if (!words.value.trim()) {
      pin.remove();
      return;
    }
    words.readOnly = true;
    words.blur();
    words.size = Math.max(4, words.value.length);
    done(() => pin.remove());
  };
  pin.addEventListener("submit", (e) => {
    e.preventDefault();
    close();
  });
  words.addEventListener("blur", close);
  pins.append(pin);
  words.focus({ preventScroll: true });
});

const hex = (value) => {
  const rgb = value.match(/\d+/g);
  return value.startsWith("rgb") && rgb
    ? `#${rgb
        .slice(0, 3)
        .map((n) => Number(n).toString(16).padStart(2, "0"))
        .join("")}`
    : value;
};
let shownFor = "";
let active = null;
function showPicked({ picked, paint }) {
  const fields = $(".tool-fields");
  $(".tool-code").hidden = !picked;
  if (!picked) {
    shownFor = "";
    $(".tool-name").textContent = "Press something on a page";
    fields.replaceChildren();
    return;
  }
  const set = (prop, value) => say(active, { set: [prop, value] });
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
          const step = (by) => () => set(prop, `${clamp(Number.parseInt(value.textContent, 10) + by * STEP[prop], 0, MOST[prop])}px`);
          const less = make("button", { type: "button", textContent: "−", ariaLabel: `${LABEL[prop]}, less`, onclick: step(-1) });
          const more = make("button", { type: "button", textContent: "+", ariaLabel: `${LABEL[prop]}, more`, onclick: step(1) });
          row.append(label, make("div", { className: "num" }, less, value, more));
        } else {
          const dots = paint.map(([c, name]) => {
            const dot = make("button", { type: "button", ariaLabel: name, onclick: () => set(prop, c) });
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
  const page = pages.find((p) => p.frame.contentWindow === source);
  if (!page || !data?.inspa) return;
  if (data.wheel) scrollBy({ top: data.wheel, behavior: "instant" });
  if (data.touched) touched = true;
  if (data.found) found = data.found;
  if (data.opened && !kept) showIdea("Made from the app's own parts and colors. It stays out of the app until you add it.");
  if (data.ready) {
    page.ready = true;
    say(page, { zoom: view.z, editing: tool === "edit", trying: tool === "try" && !kept, kept });
    for (const input of $$(".tokens input")) if (input.value !== input.defaultValue) say(page, { token: [input.dataset.token, input.value] });
    mayPlay();
  }
  if (data.step) done(() => say(page, { undo: true }));
  if (data.did) sayAll({ same: data.did }, page);
  if (data.picked && page !== active) {
    say(active, { drop: true });
    active = page;
  }
  if ("edits" in data && page === active) showPicked(data);
});

// The first time the canvas comes into view, a cursor shows what it is for: it rounds a button, then changes one color on
// every page. Whoever touches the canvas takes over. Undo takes it all back.
let found = null;
let inView = false;
let playing = false;
stage.addEventListener("pointerdown", (event) => event.isTrusted && stopDemo(), true);
stage.addEventListener("keydown", stopDemo, true);
function stopDemo() {
  touched = true;
  ghost.classList.remove("in");
}
const point = async (x, y) => {
  ghost.style.transform = `translate(${x}px, ${y}px)`;
  await sleep(1000);
  return !touched;
};
const pointTo = (el) => {
  const [a, b] = [el.getBoundingClientRect(), stage.getBoundingClientRect()];
  return point(a.left - b.left + a.width / 2, a.top - b.top + a.height / 2);
};
async function playDemo() {
  playing = true;
  remember();
  await sleep(700);
  if (touched) return;
  ghost.classList.add("in");
  if (!(await pointTo($('[data-tool="edit"]', stage)))) return;
  setTool("edit");
  await sleep(900);
  found = null;
  say(pages[0], { find: ".button" });
  await sleep(200);
  if (touched || !found) return stopDemo();
  if (!(await point(view.x + found[0] * pages[0].w * view.z, view.y + found[1] * pages[0].h * view.z))) return;
  say(pages[0], { pick: ".button" });
  await sleep(700);
  for (const px of [14, 20, 26]) {
    if (touched) return;
    say(pages[0], { set: ["border-radius", `${px}px`] });
    await sleep(200);
  }
  await sleep(600);
  const pine = $(".tokens input");
  if (touched || !(await pointTo(pine))) return;
  for (const c of ["#1b3a52", "#262f7a", "#3b2a8c"]) {
    if (touched) return;
    pine.value = c;
    pine.dispatchEvent(new Event("input"));
    await sleep(260);
  }
  pine.dispatchEvent(new Event("change"));
  await sleep(900);
  stopDemo();
  $(".hint").textContent = "Your turn. Undo takes it back.";
}
const mayPlay = () => {
  if (inView && !touched && !playing && pages.every((p) => p.ready)) playDemo();
};
let wide = 0;
new ResizeObserver(() => {
  if (stage.clientWidth === wide || !pages.length) return;
  wide = stage.clientWidth;
  look();
  draw();
}).observe(stage);
// Six running pages are only fetched when the canvas is near.
new IntersectionObserver(
  ([entry], watch) => {
    if (!entry.isIntersecting) return;
    watch.disconnect();
    load("lanewise");
    setSize(size);
    setTool("use");
    new IntersectionObserver(
      ([e]) => {
        inView = e.intersectionRatio >= 0.6;
        mayPlay();
      },
      { threshold: [0, 0.6] },
    ).observe(stage);
  },
  { rootMargin: "900px 0px" },
).observe(stage);

// The list of everything: a picture of what the mouse is over, where there is one.
const peek = $(".peek");
const all = $(".all");
for (const a of $$("[data-shot]", all)) {
  a.addEventListener("pointerenter", () => {
    peek.src = `media/${a.dataset.shot}.webp`;
    peek.classList.add("in");
  });
  a.addEventListener("pointerleave", () => peek.classList.remove("in"));
}
all.addEventListener("pointermove", (event) => {
  const r = all.getBoundingClientRect();
  const left = event.clientX - r.left > r.width / 2;
  peek.style.transform = `translate(${event.clientX - r.left + (left ? -460 : 40)}px, ${clamp(event.clientY - r.top - 140, 20, r.height - 320)}px)`;
});

// The films lie side by side on the canvas. When a film ends the next one comes, until
// someone picks one.
const strip = $(".strip");
const takes = $$(".take");
const dock = $(".takes-dock");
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
