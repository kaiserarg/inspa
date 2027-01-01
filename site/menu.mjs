// The docs menu: each page says at its top which section it is in and its place there, so pages written at the same
// time don't meet in one shared list. build.mjs says only which sections there are, and in what order.

/** The section of a page that is built and linked to, but left out of the menu. */
export const UNLISTED = "Unlisted";

/**
 * The sections in order, each with its pages in order. `pages` are `{ file, section, order }` as read from their tops.
 * Two pages with one place go by file name. A page that can't be placed is an error, and every such page is named.
 */
export function menuOf(sections, pages) {
  const wrong = [];
  for (const { file, section, order } of pages) {
    const page = `docs/${file}.md`;
    if (!section) wrong.push(`${page} has no "section:" at its top`);
    else if (section !== UNLISTED && !sections.includes(section)) wrong.push(`${page} names the section "${section}", which isn't one`);
    else if (section !== UNLISTED && !/^\d+$/.test(order ?? "")) wrong.push(`${page} needs a number as "order:" at its top`);
  }
  if (wrong.length) throw new Error(`${wrong.join("\n")}\nThe sections are: ${[...sections, UNLISTED].join(", ")}`);
  return sections
    .map((title) => ({
      title,
      pages: pages
        .filter((p) => p.section === title)
        .sort((a, b) => a.order - b.order || (a.file < b.file ? -1 : 1))
        .map((p) => p.file),
    }))
    .filter((s) => s.pages.length);
}
