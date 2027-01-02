/**
 * Whether the open design's pull request has newer changes (`GET /api/session/pull`), for the line in Chat and the one
 * in Create PR: what one of them learns, the other shows too.
 */
import type { PullNews } from "@inspa/protocol";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

/** What came of bringing them in: `clash` has the pages, or the files of none, where both changed the same lines. */
export interface PullGot {
  clash?: string[];
}

export interface PullCommands {
  check(): Promise<PullNews>;
  get(): Promise<PullGot>;
}

export interface PullState {
  pull: PullNews["pull"];
  getting: boolean;
  clash: string[] | null;
  failed: string | null;
  /** A new pull request was asked for in Chat: Create PR starts there. */
  instead: boolean;
}

export const NO_PULL: PullState = { pull: null, getting: false, clash: null, failed: null, instead: false };

/** One per window, like the comments. */
export const pullNews = createStore<PullState>(() => NO_PULL);
export const usePullNews = <U>(selector: (s: PullState) => U): U => useStore(pullNews, selector);

let asked = 0;

export async function checkPull(c: PullCommands): Promise<void> {
  const mine = ++asked;
  const got = await c.check().catch(() => null);
  // An older answer, or one from before the changes were brought in.
  if (!got || mine !== asked || pullNews.getState().getting) return;
  const same = got.pull?.state === "newer" && got.pull.commits === pullNews.getState().pull?.commits;
  pullNews.setState({ pull: got.pull, failed: null, ...(same ? {} : { clash: null }) });
}

/** Whether they are in the design now. */
export async function getPull(c: PullCommands): Promise<boolean> {
  if (pullNews.getState().getting) return false;
  asked++;
  pullNews.setState({ getting: true, failed: null, clash: null });
  try {
    const { clash } = await c.get();
    if (clash) return (void pullNews.setState({ clash }), false);
    pullNews.setState((s) => ({ pull: s.pull && { ...s.pull, state: "current" } }));
    return true;
  } catch (e) {
    pullNews.setState({ failed: (e as Error).message || "Couldn't get the newer changes" });
    return false;
  } finally {
    pullNews.setState({ getting: false });
  }
}
