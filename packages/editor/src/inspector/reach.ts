/**
 * The component a picked element is in, and whether an edit by hand is for every use of it (the default) or this one
 * (Instance.tsx). "Only here, or everywhere?": asked before a change to text or structure, or a message, changes a part
 * other places use too. The answer
 * holds for that part while the same thing stays picked. The question for a hand edit shows in the right panel
 * (Inspector.tsx), for a message under it in the chat (runs/cards.tsx).
 */
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { plainName } from "./context.js";

export type Reach = "here" | "all";

/** A part of the app: how many places in the code use it and the routes that show it. */
export interface PartUse {
  name: string;
  file: string;
  places: number;
  pages: readonly string[];
}

/** What a picked element's component is, and what this use of it has for itself. */
export interface InstanceInfo {
  component: string;
  places: number;
  pages: readonly string[];
  /** One use in the code, drawn for every item of a list. */
  list: boolean;
  /** The CSS properties set on this use alone. */
  overrides: readonly string[];
}

type Picked = InstanceInfo & { src: string; sites: readonly string[]; pick?: string };

interface ReachState {
  /** The last one read, and the element it is about. */
  instance: Picked | null;
  /** What is picked, as {@link pickKey} names it. */
  pick: string;
  answers: Readonly<Record<string, Reach>>;
  /** The last answer, for a message about what is picked. */
  said: Reach | null;
  asking: { part: PartUse; answer: (r: Reach | null) => void } | null;
}

export const reach = createStore<ReachState>(() => ({ instance: null, pick: "", answers: {}, said: null, asking: null }));
export const useReach = <T>(pick: (s: ReachState) => T): T => useStore(reach, pick);

/** Another pick forgets the answers, and the question that waited is taken back. */
export function setPick(pick: string): void {
  const s = reach.getState();
  if (s.pick === pick) return;
  reach.setState({ pick, answers: {}, said: null, asking: null });
  s.asking?.answer(null);
}

/** Used in one place and on one page: nothing to ask. */
export const isShared = (p: PartUse): boolean => p.places > 1 || p.pages.length > 1;

export function answer(part: string, r: Reach): void {
  const { asking } = reach.getState();
  reach.setState((s) => ({ answers: { ...s.answers, [part]: r }, said: r, asking: asking?.part.name === part ? null : asking }));
  if (asking?.part.name === part) asking.answer(r);
}

/** Asks about `part` unless it was answered. Null: they picked something else instead, so nothing is to be changed. */
export function ask(part: PartUse): Promise<Reach | null> {
  const s = reach.getState();
  const said = s.answers[part.name];
  if (said) return Promise.resolve(said);
  s.asking?.answer(null);
  return new Promise((resolve) => reach.setState({ asking: { part, answer: resolve } }));
}

const plain = (src: string) => src.split("#")[0]!;
const fileOf = (src: string) => plain(src).replace(/(:\d+){1,2}$/, "");

/**
 * What is known of the use `el` is in; null until it is read, or when no component is around it. An edit gives the place
 * new marks and can move its line: until it is read again, what was known of the same pick still holds. Without that, a
 * quick second edit to an instance would go to the component.
 */
export function instanceOf(
  el: { src: string; sites?: readonly string[] },
  { instance: at, pick }: Pick<ReachState, "instance" | "pick"> = reach.getState(),
): InstanceInfo | null {
  if (!at) return null;
  if (plain(at.src) === plain(el.src) && at.sites.map(plain).join() === (el.sites ?? []).map(plain).join()) return at;
  return at.pick && at.pick === pick && fileOf(at.src) === fileOf(el.src) ? at : null;
}

/** What an edit by hand on `el` changes: this use of its component, or the component. For a `DesignWrite`. */
export function appliesTo(el: { src: string; sites?: readonly string[] }): { appliesTo?: "one" | "component"; sites?: readonly string[] } {
  if (!el.sites?.length) return {};
  const { answers } = reach.getState();
  const info = instanceOf(el);
  const one = !!info && info.places > 1 && answers[info.component] === "here";
  return { appliesTo: one ? "one" : "component", sites: el.sites };
}

/** Which elements on the page show `props` while they are tried on `el`: the ones an edit would change. */
export function previewOn(
  el: { src: string; sites?: readonly string[]; usage?: string; nth: number },
  props: readonly string[],
): { usage?: string; nth?: number; except?: number } {
  if (appliesTo(el).appliesTo === "one") return el.usage ? { usage: el.usage } : { nth: el.nth };
  const own = instanceOf(el)?.overrides ?? [];
  // It keeps its own value when the component changes.
  return props.length && props.every((p) => hasOwn(own, p)) ? { except: el.nth } : {};
}

export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "Page header": a component's name in plain words. */
export const partName = (name: string): string => plainName(name, true);

/** "Button is used in 45 places, on 11 pages." */
export function reachWords(p: PartUse): string {
  const pages = p.pages.length;
  if (p.places > 1) return `${partName(p.name)} is used in ${p.places} places${pages ? `, on ${count(pages, "page")}` : ""}.`;
  return `${partName(p.name)} is on ${count(pages, "page")}.`;
}

const PAIRS: ReadonlyArray<[RegExp, RegExp]> = [
  [/^padding(-|$)/, /^padding(-|$)/],
  [/^margin(-|$)/, /^margin(-|$)/],
  [/^border-.*radius$/, /^border-.*radius$/],
  [/^background(-|$)/, /^background$/],
  [/^border-(?:(?:top|right|bottom|left)-)?(color|width|style)$/, /^border$/],
];
const SIDE = /-(top|right|bottom|left)(?:-|$)/;
const axis = (p: string) => (p.endsWith("-inline") ? ["left", "right"] : p.endsWith("-block") ? ["top", "bottom"] : null);

/** Whether one of `own` says something about `prop`: `padding` about `padding-left`, but not `padding-top`. */
export function hasOwn(own: readonly string[], prop: string): boolean {
  return own.some((o) => {
    if (o === prop) return true;
    if (!PAIRS.some(([p, q]) => (p.test(prop) && q.test(o)) || (p.test(o) && q.test(prop)))) return false;
    const [a, b] = [SIDE.exec(prop)?.[1], SIDE.exec(o)?.[1]];
    if (a && b) return a === b;
    if (a && axis(o)) return axis(o)!.includes(a);
    if (b && axis(prop)) return axis(prop)!.includes(b);
    return !(axis(o) && axis(prop));
  });
}
