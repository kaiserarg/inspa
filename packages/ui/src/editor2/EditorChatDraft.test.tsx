// The message box while the editor is still starting: the open chat comes before the editor knows which design is open,
// and only then does a new chat have a name to keep its words under.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createDocStore, createDraftKeeper, createRunsStore, createSessionStore, createViewStore, Editor, type ChatsData, type KeptDraft } from "@inspa/editor";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";

beforeEach(() => {
  vi.stubGlobal("CSS", undefined);
  const proto = Element.prototype as unknown as Record<string, unknown>;
  if (!proto.getAnimations) proto.getAnimations = () => [];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("words typed in a new chat before the design is known stay in the box, and out of the chat that was open", async () => {
  const kept: Record<string, KeptDraft | null> = {};
  const drafts = createDraftKeeper({ read: async () => ({}), write: async (key, draft) => void (kept[key] = draft) }, 0);
  const store = createStore<ChatsData>(() => ({
    original: false,
    list: [{ id: "a", title: "Make this louder" } as ChatsData["list"][number]],
    openId: "a",
    title: "Make this louder",
    messages: [],
    error: null,
  }));
  const chats = { store, drafts, open: (openId: string | null) => store.setState({ openId, title: null }), search: () => {} };
  const session = createSessionStore();
  render(
    <Editor
      session={session}
      doc={createDocStore({ frames: [], loaded: true })}
      view={createViewStore({ reducedMotion: true, placed: true })}
      runs={{ store: createRunsStore(), commands: {}, chats }}
    />,
  );
  await act(() => drafts.ready);
  const box = () => screen.getByTestId<HTMLTextAreaElement>("composer-input");
  fireEvent.change(box(), { target: { value: "For the first chat" } });
  fireEvent.click(screen.getByTestId("chat-new"));
  expect(box().value).toBe("");
  fireEvent.change(box(), { target: { value: "Tidy the settings page" } });
  act(() => session.setState({ designs: { open: "blue", designs: [], original: { direct: false } } as never }));
  expect(box().value).toBe("Tidy the settings page");
  await drafts.flush();
  expect(Object.entries(kept).map(([key, d]) => [key, d?.text])).toEqual([
    ["a", "For the first chat"],
    ["new:blue", "Tidy the settings page"],
  ]);
});
