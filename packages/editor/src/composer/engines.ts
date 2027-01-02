/** The engine in use, as the message box names and swaps it. */
import { useEffect, useState } from "react";
import { createExtrasApi, type Engines, onEngines } from "../extras/extrasApi.js";

/** Read when the editor opens and again each time its menu does. Null while unknown, and without an Inspa to ask. */
export function useEngines(on: boolean, menuOpen: boolean): Engines | null {
  const [engines, setEngines] = useState<Engines | null>(null);
  useEffect(() => (on ? onEngines(setEngines) : undefined), [on]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: opening the menu reads them again
  useEffect(() => {
    if (!on) return;
    let live = true;
    createExtrasApi()
      .engines()
      .then(
        (now) => live && Array.isArray(now.engines) && setEngines(now),
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [on, menuOpen]);
  return engines;
}

export const putInUse = (id: string): Promise<Engines> => createExtrasApi().useEngine(id);
