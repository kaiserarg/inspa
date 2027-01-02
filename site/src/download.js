// download.html: the light behind the heading, and the card for this computer first. A button that named a system wins.
import { sky } from "./sky.js";

const mac = document.querySelector("#mac");
const windows = document.querySelector("#windows");
function first() {
  const card = { "#mac": mac, "#windows": windows }[location.hash] ?? (/Mac OS X/.test(navigator.userAgent) ? mac : windows);
  for (const one of [mac, windows]) one.classList.toggle("yours-first", one === card);
}
first();
addEventListener("hashchange", first);
// The page opens at its top: both cards are in view there.
if (location.hash) requestAnimationFrame(() => scrollTo({ top: 0, behavior: "instant" }));

const draw = sky(document.querySelector(".sky"), () =>
  innerWidth > 900 ? { heart: [0.82, 0.7], calm: [-0.3, 0.1], reach: 0.6, melt: 0.35 } : { heart: [0.88, 0.8], calm: [0.3, 0.6], reach: 0.5, melt: 0.35 },
);
const opened = performance.now();
const frame = (now) => {
  draw(1.1 + (now - opened) * 0.00013);
  requestAnimationFrame(frame);
};
if (matchMedia("(prefers-reduced-motion: reduce)").matches) draw(1.1);
else requestAnimationFrame(frame);
