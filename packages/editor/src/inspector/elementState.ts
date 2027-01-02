/**
 * Hover, pressed and focus by hand: which of an element's states the Design tab is changing. While one is picked the
 * page holds it, so what the fields read is how the element looks in it, and a change is written for that state alone
 * (`POST /api/motion`, `states`). Leaving the element lets the state go.
 */
import { useEffect, useRef, useState } from "react";
import { useCommands } from "../stores.js";
import { useOverlay } from "../overlay/selection.js";
import type { MotionDecl, MotionInfo, MotionTarget } from "./commands.js";
import type { DesignTarget } from "./designModel.js";

export type StateId = "default" | "hover" | "active" | "focusVisible";

export const STATE_CHOICES: ReadonlyArray<{ id: StateId; label: string }> = [
  { id: "default", label: "Default" },
  { id: "hover", label: "Hover" },
  { id: "active", label: "Pressed" },
  { id: "focusVisible", label: "Focus" },
];

/** What the overlay calls each one. */
export const FORCED = { hover: "hover", active: "active", focusVisible: "focus-visible" } as const;

const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"].map((c) => `border-${c}-radius`);

/** The picked element as the page has it (the overlay's `class-list`, `tag-name` and `above-list`), for the state rules. */
export function onPage(styles: Record<string, string> | undefined, width?: number): MotionTarget["on"] {
  const list = (v: string | undefined) => v?.split(" ").filter(Boolean) ?? [];
  const classes = list(styles?.["class-list"]);
  if (!classes.length) return undefined;
  const tag = styles?.["tag-name"];
  return { classes, above: list(styles?.["above-list"]), ...(tag ? { tag } : {}), ...(width ? { width } : {}) };
}

/** What a state can set, each with the names the code may write it under (core's `state-props.ts` has the same). */
const GROUPS: Record<string, readonly string[]> = {
  "background-color": ["background-color", "background"],
  color: ["color"],
  border: ["border", "border-width", "border-style", "border-color"],
  "box-shadow": ["box-shadow"],
  "border-radius": ["border-radius", ...CORNERS],
  opacity: ["opacity"],
};

/** The group a property belongs to; undefined when a state can't be given it by hand. */
export const stateGroup = (prop: string): string | undefined => Object.keys(GROUPS).find((g) => GROUPS[g]!.includes(prop));

/** The declarations that take back what a state says about `prop`. */
export const takeBack = (prop: string): MotionDecl[] => (GROUPS[stateGroup(prop) ?? ""] ?? []).map((p) => ({ prop: p, value: "" }));

/** A border at rest has no width: adding one in a state only would move what is around it. */
export const hasNoBorder = (rest: Record<string, string>): boolean =>
  ["top", "right", "bottom", "left"].every((s) => !parseFloat(rest[`border-${s}-width`] ?? "") || /^(none|hidden)$/.test(rest[`border-${s}-style`] ?? ""));

/** A 1px line drawn inside the element, in front of the shadow it has. It takes no room. */
export const insideLine = (colour: string, shadow: string): string => `inset 0 0 0 1px ${colour}${shadow && shadow !== "none" ? `, ${shadow}` : ""}`;

export function useElementState(at: MotionTarget | null, key: string, target: DesignTarget) {
  const commands = useCommands();
  const [picked, setPicked] = useState<{ key: string; id: StateId }>({ key, id: "default" });
  // Another element starts at rest, before anything is read for it.
  const state = picked.key === key ? picked.id : "default";
  const [info, setInfo] = useState<MotionInfo | null>(null);
  const rev = useOverlay((s) => s.rev);
  const latest = useRef(target);
  latest.current = target;
  useEffect(() => {
    if (state === "default") return;
    latest.current.preview([]);
    latest.current.forceState(FORCED[state]);
    // The styles are read again once the page is in the state, and again after its own transition.
    const again = [50, 700].map((ms) => setTimeout(() => latest.current.refresh(), ms));
    return () => {
      again.forEach(clearTimeout);
      latest.current.preview([]);
      latest.current.forceState(null);
      setTimeout(() => latest.current.refresh(), 50);
    };
  }, [state, key]);
  const infoKey = `${key}|${state !== "default"}`;
  useEffect(() => setInfo(null), [key]);
  useEffect(() => {
    if (state === "default" || !at || !commands.readMotion) return;
    let live = true;
    commands.readMotion(at).then(
      (i) => live && setInfo(i),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [infoKey, rev, commands]);
  return {
    state,
    pick: (id: StateId) => setPicked({ key, id }),
    /** What the picked state sets by itself. */
    own: state === "default" ? [] : (info?.stateProps?.[state] ?? []),
    setInfo,
  };
}
