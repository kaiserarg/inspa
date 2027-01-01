/**
 * What the alpha leaves out of sight. The code and its tests stay: a test, or a developer, turns it back on with
 * `localStorage["inspa:links"] = "1"` and a reload.
 */
function on(key: string): boolean {
  try {
    return globalThis.localStorage?.getItem(key) === "1";
  } catch {
    return false;
  }
}

/** Arrows between pages that link to each other (⇧C), and a prototype's flow: the arrows between its screens and the panel that edits them. */
export const SHOW_LINKS = on("inspa:links");
