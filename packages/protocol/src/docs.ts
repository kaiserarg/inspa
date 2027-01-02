/** Where the docs are: the one address the app's Help and the command line point to. Each page is a file in site/docs. */
export const DOCS_URL = "https://inspa.app/docs/";

/** A docs page, and optionally the heading to land on: `docsUrl("designs", "undo")`. */
export function docsUrl(page = "index", section?: string): string {
  return `${DOCS_URL}${page}.html${section ? `#${section}` : ""}`;
}
