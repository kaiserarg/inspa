/**
 * Component or Instance: whether an edit by hand changes the component, so every use of it, or the picked use alone. An
 * instance keeps what was changed on it when the component changes; a yellow dot marks each such value, in the panel's
 * head and beside the field, and a click on it goes back to the component's.
 */
import { useEffect, useMemo, useState } from "react";
import type { ElementRef } from "../overlay/selection.js";
import { useOverlay } from "../overlay/selection.js";
import { tip } from "../surfaces/tips.js";
import { useCommands, useSession } from "../stores.js";
import { propWords } from "../history/styleWords.js";
import { editTitle } from "./edits.js";
import { answer, count, hasOwn, instanceOf, partName, reach, useReach, type InstanceInfo } from "./reach.js";
import { Seg } from "./Seg.js";

/** Reads what is picked again whenever its code can have changed. Mounted once, whatever the panel shows. */
export function useInstance(el: ElementRef | null): void {
  const { instanceAt, writeStyle } = useCommands();
  const rev = useOverlay((s) => s.rev);
  const step = useSession((s) => s.cur);
  const src = el?.src;
  const sites = el?.sites?.join("\n") ?? "";
  useEffect(() => {
    if (!instanceAt || !writeStyle || !src) return reach.setState({ instance: null });
    let gone = false;
    const at = sites ? sites.split("\n") : [];
    instanceAt(src, at).then(
      (info) => !gone && reach.setState({ instance: info ? { ...info, src, sites: at, pick: reach.getState().pick } : null }),
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [instanceAt, writeStyle, src, sites, rev, step]);
}

/** What the picked element's use of its component is, and which of the two an edit changes. */
export function useApplies(el: ElementRef | null): {
  info: InstanceInfo | null;
  to: "here" | "all";
  can: boolean;
} {
  const instance = useReach((s) => s.instance);
  const pick = useReach((s) => s.pick);
  const answers = useReach((s) => s.answers);
  return useMemo(() => {
    const info = el ? instanceOf(el, { instance, pick }) : null;
    const can = !!info && info.places > 1 && !!el?.sites?.length;
    return {
      info,
      can,
      to: can && answers[info.component] === "here" ? "here" : "all",
    };
  }, [el, instance, pick, answers]);
}

/** Sides and corners as the one thing they belong to, for a line of text. */
const groupOf = (prop: string) =>
  prop
    .replace(/^(padding|margin)-.*/, "$1")
    .replace(/^border-.*radius$/, "border-radius")
    .replace(/^background-color$/, "fill");
const words = (own: readonly string[]) => [...new Set(own.map(groupOf))].map((p) => propWords(p).toLowerCase());
const listed = (xs: readonly string[]) =>
  xs.length > 3 ? `${xs.length} values` : xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? "");

function useReset(el: ElementRef, route: string | undefined, name: string) {
  const { resetInstance } = useCommands();
  const [failed, setFailed] = useState(false);
  const run = (props?: readonly string[], label = "Everything") => {
    if (!resetInstance || !el.sites?.length) return;
    setFailed(false);
    resetInstance({
      src: el.src,
      sites: el.sites,
      ...(props ? { props } : {}),
      title: editTitle(name, label, "its own", "the component's"),
      ...(route ? { route } : {}),
    }).catch(() => setFailed(true));
  };
  return { run, failed, can: !!resetInstance };
}

/** In the panel's head: the choice, what an edit changes now, and what this one has for itself. */
export function InstanceChoice({ el, route }: { el: ElementRef; route: string | undefined }) {
  const { info, to, can } = useApplies(el);
  const name = info ? partName(info.component) : "";
  const reset = useReset(el, route, name);
  if (!info) return null;
  const own = info.overrides;
  const pages = info.pages.length;
  const says =
    to === "here"
      ? info.list
        ? `Changes every row of this list. They share one ${name} in the code.`
        : `Changes only this ${name}.`
      : info.places > 1
        ? `Changes ${name} in all ${info.places} places${pages > 1 ? `, on ${count(pages, "page")}` : ""}.`
        : info.list
          ? "Changes every row of this list."
          : pages > 1
            ? `Shows on ${count(pages, "page")}. A change shows on all of them.`
            : "";
  return (
    <>
      {can && (
        <Seg
          label="Changes apply to"
          testId="editor-applies"
          options={[
            { id: "all", label: "Component" },
            { id: "here", label: "Instance" },
          ]}
          value={to}
          onChange={(next) => answer(info.component, next)}
        />
      )}
      {says && (
        <p className="w" data-testid="editor-applies-note">
          {says}
        </p>
      )}
      {can && own.length > 0 && (
        <p className="w ed-own" data-testid="editor-own">
          <i className="ed-own-d" aria-hidden="true" />
          <span>{`${to === "here" ? "Has its own" : "This one keeps its own"} ${listed(words(own))}.`}</span>
          {reset.can && (
            <button type="button" data-testid="editor-own-reset" {...tip("Use the component's values again")} onClick={() => reset.run()}>
              Reset
            </button>
          )}
        </p>
      )}
      {reset.failed && (
        <p className="w" role="status">
          Couldn't reset it. Nothing was changed.
        </p>
      )}
    </>
  );
}

/** Beside a value this one has for itself. A click goes back to the component's. */
export function OwnDot({ el, prop, label, route }: { el: ElementRef; prop: string; label: string; route: string | undefined }) {
  const { info, can } = useApplies(el);
  const reset = useReset(el, route, info ? partName(info.component) : "");
  if (!info || !can || !hasOwn(info.overrides, prop)) return null;
  const say = `${label} is set on this instance. Reset it to the component's`;
  return (
    <button
      type="button"
      className="ed-own-b"
      aria-label={say}
      {...tip("Set on this instance. Click to reset")}
      data-testid={`editor-own-${prop}`}
      disabled={!reset.can}
      onClick={() => reset.run([prop], label)}
    >
      <i className="ed-own-d" aria-hidden="true" />
    </button>
  );
}
