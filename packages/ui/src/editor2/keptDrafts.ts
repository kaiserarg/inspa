/** Unsent messages, kept by the server (`/api/view-state/drafts`): a browser's storage belongs to one port. */
import { createDraftKeeper, type DraftKeeper, type DraftsHost, type KeptDraft } from "@inspa/editor";

const PATH = "/api/view-state/drafts";
/** A browser sends no bigger body while its page goes. */
const LEAVING_MAX = 60_000;

export function serverDrafts(fetchImpl: typeof fetch = (...a) => fetch(...a)): DraftsHost {
  return {
    async read() {
      const res = await fetchImpl(PATH);
      if (!res.ok) return {};
      return ((await res.json()) as { drafts?: Record<string, KeptDraft> }).drafts ?? {};
    },
    async write(key, draft, leaving) {
      const body = JSON.stringify({ key, draft });
      const res = await fetchImpl(PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        keepalive: !!leaving && body.length < LEAVING_MAX,
      });
      // A server that keeps nothing says so; anything else is tried again.
      if (!res.ok && res.status !== 409 && res.status !== 404) throw new Error(`drafts: ${res.status}`);
    },
  };
}

let keeper: DraftKeeper | undefined;

/** The page's one keeper. What is still waiting is written as the page goes. */
export function pageDrafts(): DraftKeeper {
  if (!keeper) {
    const made = createDraftKeeper(serverDrafts());
    window.addEventListener("pagehide", () => void made.flush(true));
    keeper = made;
  }
  return keeper;
}

/** Resolves once every draft is written: a tab is closed only then. */
export const draftsSaved = (): Promise<void> => keeper?.flush() ?? Promise.resolve();
