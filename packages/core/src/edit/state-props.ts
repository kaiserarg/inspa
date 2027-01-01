/**
 * What the Design tab changes for one state (hover, pressed, focus) alone: the looks a state can have without moving
 * anything around it, apart from a border. A source may write one under several names (`border-width`, `border`).
 */
import { type ClassChange, planChange, splitVariants } from "../tailwind/classes.js";
import type { TailwindTheme } from "../tailwind/theme.js";

export const STATE_PROPS = ["background-color", "color", "border", "box-shadow", "border-radius", "opacity"] as const;
export type StateProp = (typeof STATE_PROPS)[number];

const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"].map((c) => `border-${c}-radius`);

/** The declarations each one is written as. */
export const STATE_PROP_NAMES: Record<StateProp, readonly string[]> = {
  "background-color": ["background-color", "background"],
  color: ["color"],
  border: ["border", "border-width", "border-style", "border-color"],
  "box-shadow": ["box-shadow"],
  "border-radius": ["border-radius", ...CORNERS],
  opacity: ["opacity"],
};

/** A value of each kind, to ask Tailwind's writer which utilities that property's own write would replace. */
const SAMPLE: Record<string, string> = {
  "background-color": "transparent",
  color: "transparent",
  "border-width": "1px",
  "border-style": "solid",
  "border-color": "transparent",
  "box-shadow": "none",
  "border-radius": "1px",
  ...Object.fromEntries(CORNERS.map((c) => [c, "1px"])),
  opacity: "0.5",
};

/** Whether the utility `base` ("bg-red-500") says something about the property `prop`. */
export function utilitySays(base: string, prop: string, theme: TailwindTheme): boolean {
  const value = SAMPLE[prop];
  const change: ClassChange | null = value === undefined ? null : { prop, value };
  return !!change && !!planChange(change, theme)?.replaces(base);
}

/** Which of {@link STATE_PROPS} a state's rule, given as its declarations' names, sets. */
export const statePropsOfDecls = (props: readonly string[]): StateProp[] => STATE_PROPS.filter((p) => STATE_PROP_NAMES[p].some((n) => props.includes(n)));

/** The same for the utilities one Tailwind variant ("hover:") puts on an element. */
export function statePropsOfClasses(classes: string, variant: string, theme: TailwindTheme): StateProp[] {
  const bases = classes
    .split(/\s+/)
    .map(splitVariants)
    .filter((c) => c.variants === variant)
    .map((c) => c.base);
  return STATE_PROPS.filter((p) => STATE_PROP_NAMES[p].some((n) => bases.some((b) => utilitySays(b, n, theme))));
}

/** `classes` without what `variant` says about `prop`. */
export function withoutStateClasses(classes: string, variant: string, prop: string, theme: TailwindTheme): string {
  return classes
    .split(/\s+/)
    .filter((cls) => {
      const c = splitVariants(cls);
      return !(c.variants === variant && utilitySays(c.base, prop, theme));
    })
    .join(" ");
}
