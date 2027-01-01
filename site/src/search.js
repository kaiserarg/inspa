// What the docs' search makes of what is typed, and how well a page or a part of it answers. docs.js shows the results;
// scripts/docs-search.test.mjs tries it.

/** What people type, and the docs' own words for it. */
const ALSO = [
  [/\bdark ?mode\b/, "dark"],
  [/\bresponsive\b/, "screen size"],
  [/\boffline\b/, "leaves your computer"],
  [/\b(price|pricing|free)\b/, "cost"],
  [/\bscreenshots?\b/, "image"],
  [/\buninstall\b/, "remove"],
  [/\brevert\b/, "undo"],
  [/\bpublish\b/, "share"],
  [/\bdeploy\b/, "merge"],
  [/\b(not working|broken)\b/, "troubleshooting"],
];
/** The start of a question and the small words, which say nothing about the page that answers. */
const ASKING = /^(how (do|can|to)( i| you)?( to)?|where (is|are|do i)|what (is|are)|can i)\b/;
const SMALL = /\b(a|an|the|my)\b/g;

const lower = (text) => text.toLowerCase();

export function terms(input) {
  let typed = lower(input)
    .replace(/[?!]+|[.,]+(?=\s|$)/g, " ")
    .trim();
  typed = typed.replace(ASKING, " ");
  for (const [said, meant] of ALSO) typed = typed.replace(said, meant);
  return typed.replace(SMALL, " ").split(/\s+/).filter(Boolean);
}

/** 0 when a word is nowhere. A word in the part's heading counts most, then in the page's title, then in the text. */
export function score(entry, words) {
  let total = 0;
  for (const word of words) {
    const h = lower(entry.h);
    const p = lower(entry.p);
    const x = lower(entry.x);
    if (h.startsWith(word) || h.includes(` ${word}`)) total += 8;
    else if (p.includes(word)) total += entry.h ? 3 : 10;
    // Of two parts that only mention it, the one that says it more often comes first.
    else if (x.includes(word)) total += 1 + Math.min(x.split(word).length - 2, 5) / 10;
    else return 0;
  }
  return total;
}
