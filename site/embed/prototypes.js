// An idea for each sample, tried out on top of the app the way a prototype in Inspa is: something that does nothing in the
// app yet opens a window, drawn with the app's own classes and colors. app.css and the sample's files stay as they are.
const face = (name, color) =>
  `<i style="background:${color}">${name
    .split(" ")
    .map((part) => part[0])
    .join("")}</i>`;
const row = (name, color, what) => `<li>${face(name, color)}<b>${name}</b><span>${what}</span></li>`;

export const PROTOTYPES = {
  lanewise: {
    opens: ".board-title ~ .button, .people ~ .button",
    window: `<h1>Share Spring launch</h1>
      <div class="try-field"><input aria-label="Email" value="sam@northwind.example"><button type="button" class="button">Invite</button></div>
      <ul>${row("Maya Ortiz", "#ffb199", "Owner")}${row("Jonas Berg", "#9fd8c0", "Can edit")}${row("Priya Nair", "#f7d070", "Can edit")}</ul>
      <p><b>Anyone with the link</b><span>Can look</span></p>`,
  },
  dealfold: {
    opens: ".nav .button",
    window: `<h1>New deal</h1>
      <label>Company<input value="Harbor Coffee"></label>
      <label>Value<input value="$18,000"></label>
      <ul>${row("Lena Voss", "#f3bfd0", "Owner")}</ul>
      <button type="button" class="button">Add to pipeline</button>`,
  },
  deskfern: {
    opens: ".talk-head p",
    window: `<h1></h1>
      <ul><li><b>First wrote</b><span>12 January</span></li><li><b>Questions so far</b><span>4</span></li><li><b>Usual answer time</b><span>2 hours</span></li></ul>
      <p><b>Plan</b><span>Team, 14 people</span></p>`,
    fill: (box, from) => {
      box.querySelector("h1").textContent = from.textContent.trim();
    },
  },
};

export const WINDOW_CSS = `
.try-over { position: fixed; inset: 0; z-index: 8; display: grid; place-items: center; background: color-mix(in srgb, var(--ink) 45%, transparent); animation: try-in 200ms ease-out; }
.try-window { display: grid; gap: 22px; width: min(520px, calc(100vw - 32px)); padding: 32px; border-radius: calc(var(--radius) * 2); background: #fff; font-size: 18px; animation: try-rise 260ms cubic-bezier(.2, .8, .2, 1); }
.try-window h1 { font-size: 30px; line-height: 1.1; letter-spacing: -.03em; }
.try-window input { width: 100%; padding: 10px 14px; border: 1px solid var(--line); border-radius: var(--radius); background: none; }
.try-window label { display: grid; gap: 6px; font-weight: 600; } .try-window label input { font-weight: 400; }
.try-field { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; }
.try-window ul { display: grid; gap: 14px; margin: 0; padding: 0; list-style: none; }
.try-window li, .try-window p { display: flex; align-items: center; gap: 14px; }
.try-window li span, .try-window p span { margin-left: auto; color: var(--quiet); }
.try-window p { padding-top: 20px; border-top: 1px solid var(--line); }
.try-window i { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; color: var(--ink); font: 600 15px/1 inherit; font-style: normal; }
.try-spot { width: fit-content; cursor: pointer; }
.trying .try-spot { outline: 3px solid #6d28d9; outline-offset: 4px; animation: try-pulse 1.5s ease-in-out infinite; }
@keyframes try-in { from { opacity: 0; } }
@keyframes try-rise { from { opacity: 0; transform: translateY(28px); } }
@keyframes try-pulse { 50% { outline-offset: 8px; } }
@media (prefers-reduced-motion: reduce) { .try-over, .try-window, .try-spot { animation: none !important; } }`;
