/**
 * What is written at each box's stamps (`inspa:boxes`), so that the editor finds a picked element again after an edit
 * moved its lines. The same identities as in a selection token (./element.ts `locationProof`), for up to thousands of
 * elements and several times a second while the page scrolls: so each element's answer is kept, and given again while
 * its stamps and the texts they are true of are the same.
 */
import { parseSrc } from "./element.js";
import { marksOf, type ElementMarks } from "./runtime-source/marks.js";
import { pluginMarkOf, renderedRevOf } from "./runtime-source/plugin-revs.js";
import { revsOf } from "./runtime-source/versions.js";

export interface BoxMarks {
  mark?: string;
  usageMark?: string;
}

type At = ReturnType<typeof parseSrc>;

interface Kept {
  src: string;
  usage: string | null;
  at: At;
  usedAt: At;
  /** What `marks` was made from: each file's text, and the runtime lookup's marks of the element. */
  rev?: string;
  usageRev?: string;
  noted?: ElementMarks;
  marks?: BoxMarks;
}

const kept = new WeakMap<Element, Kept>();

/** Reads the marks of elements of `win` stamped `src` and `usage`. For one look at the page: a file's text is looked up once. */
export function boxMarks(win: Window | null): (el: Element, src: string, usage: string | null) => BoxMarks {
  if (!win) return () => ({});
  const revs = new Map<string, string | undefined>();
  const revOf = (file: string): string | undefined => {
    if (!revs.has(file)) revs.set(file, revsOf(win, [file])?.[file]);
    return revs.get(file);
  };
  return (el, src, usage) => {
    let its = kept.get(el);
    if (!its || its.src !== src || its.usage !== usage) kept.set(el, (its = { src, usage, at: parseSrc(src), usedAt: usage ? parseSrc(usage) : null }));
    const { at, usedAt } = its;
    let rev = at ? revOf(at.file) : undefined;
    let usageRev = usedAt ? revOf(usedAt.file) : undefined;
    const runtime = rev !== undefined || usageRev !== undefined;
    if (!runtime) {
      // A page of the build plugin: the text the element was rendered from.
      if (at) rev = renderedRevOf(win, el, at.file);
      if (usedAt) usageRev = usedAt.file === at?.file ? rev : renderedRevOf(win, el, usedAt.file);
    }
    const noted = runtime ? marksOf(el) : undefined;
    if (its.marks && its.rev === rev && its.usageRev === usageRev && its.noted === noted) return its.marks;
    const read = (place: At, text: string | undefined, known: { text: string } | undefined) => {
      const mark = !place || !text ? undefined : runtime ? known : pluginMarkOf(win, place.file, text, place.line, place.column ?? 0);
      return mark && `${text}.${mark.text}`;
    };
    const mark = read(at, rev, noted?.mark);
    const usageMark = read(usedAt, usageRev, noted?.usageMark);
    const marks: BoxMarks = { ...(mark ? { mark } : {}), ...(usageMark ? { usageMark } : {}) };
    kept.set(el, { ...its, rev, usageRev, noted, marks });
    return marks;
  };
}
