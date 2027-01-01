/**
 * The parts of libraries added by their link that the project hasn't got: what Assets and the Library show for them,
 * and the box that asks, the first time for each library, before one is copied in.
 */
import { useEffect, useMemo, useRef } from "react";
import type { LibraryPart, PartPlan, RegistryLibrary } from "./commands.js";
import { useLibrary } from "./libraryView.js";
import { words } from "./model.js";

const NONE: readonly RegistryLibrary[] = [];

/** One that isn't in the project, as a part: nothing to draw, and `remote` says where it is copied from. */
export const remotePart = (l: RegistryLibrary, p: RegistryLibrary["parts"][number]): LibraryPart => ({
  id: `remote:${l.id}/${p.name}`,
  name: p.name,
  file: "",
  line: 0,
  uses: 0,
  places: [],
  pages: [],
  props: [],
  with: [],
  kinds: [],
  words: null,
  drawn: false,
  flags: [],
  library: l.id,
  ...(p.description ? { about: p.description } : {}),
  remote: { link: l.link, part: p.name, library: l.id, libraryName: l.name },
});

/** The project's parts, then those its added libraries still have for it. */
export function useAllParts(): readonly LibraryPart[] {
  const parts = useLibrary((s) => s.data?.parts);
  const registry = useLibrary((s) => s.registry ?? NONE);
  return useMemo(() => [...(parts ?? []), ...registry.flatMap((l) => l.parts.map((p) => remotePart(l, p)))], [parts, registry]);
}

const KEY = "inspa.editor.libraryOk";

/** The libraries, by their address, the person has let a part be copied from. */
function allowed(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((l): l is string => typeof l === "string") : [];
  } catch {
    return [];
  }
}

/** Whether to ask before copying: the first time for a library, when there is something to copy. */
export const mustAsk = (link: string, plan: PartPlan): boolean =>
  !allowed().includes(link) && !!(plan.files.length || plan.styles || plan.packages.length || plan.devPackages.length);

export function allow(link: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...allowed(), link])]));
  } catch {
    // Storage blocked: it asks again next time.
  }
}

export interface Asking {
  plan: PartPlan;
  /** The library's name. */
  from: string;
  answer: (yes: boolean) => void;
}

export function PlanAsk({ plan, from, answer }: Asking) {
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => yes.current?.focus({ preventScroll: true }), []);
  const packages = [...plan.packages, ...plan.devPackages];
  return (
    <div
      className="ed-lib-ask"
      role="alertdialog"
      aria-label={`Add ${words(plan.title)} from ${from}`}
      data-testid="library-ask"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        answer(false);
      }}
    >
      <b>
        Add {words(plan.title)} from {from}?
      </b>
      <ul>
        {plan.files.map((f) => (
          <li key={f.path}>Copies {f.path}</li>
        ))}
        {plan.styles && <li>Adds styles to {plan.styles.file}</li>}
        {!!packages.length && <li>Installs {packages.join(", ")}</li>}
      </ul>
      <p>This is somebody else's code. Next time, parts of {from} are added without asking.</p>
      <div>
        <button ref={yes} type="button" className="ed-lib-btn ed-lib-btn--sm ed-lib-btn--ink" onClick={() => answer(true)} data-testid="library-ask-add">
          Add
        </button>
        <button type="button" className="ed-lib-btn ed-lib-btn--sm" onClick={() => answer(false)} data-testid="library-ask-cancel">
          Cancel
        </button>
      </div>
    </div>
  );
}
