/** `sites` of an API body (untrusted JSON): undefined when left out, null when it isn't a short list of places. */
export function parseSites(v: unknown): string[] | null | undefined {
  if (v === undefined || v === null) return undefined;
  return Array.isArray(v) && v.length <= 8 && v.every((s) => typeof s === "string" && s) ? (v as string[]) : null;
}
