// @vitest-environment jsdom
// New state in the open page's state menu: its button names the agent that will make the state.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { createDocStore, type Frame } from "../doc.js";
import { createSessionStore } from "../session.js";
import { EditorContext, type EditorCommands } from "../stores.js";
import { createViewStore } from "../view.js";
import { createFramesStore, FramesProvider } from "./facts.js";
import { StatePicker } from "./OpenPageMenus.js";

afterEach(cleanup);

const page: Frame = { id: "inv", name: "Invoices", route: "/invoices", x: 0, y: 0, w: 900, h: 400, src: "about:blank" };

function open(agent: string | null) {
  const session = createSessionStore();
  const say = (to: string | null) => session.getState().mirror({ facts: { ...session.getState().facts, agent: to } });
  say(agent);
  const commands = { prompt: () => undefined } as EditorCommands;
  render(
    <EditorContext value={{ session, doc: createDocStore({ frames: [page], loaded: true }), view: createViewStore({}), commands }}>
      <FramesProvider value={{ store: createFramesStore(), commands: { addState: async () => null } }}>
        <StatePicker page={page} />
      </FramesProvider>
    </EditorContext>,
  );
  fireEvent.click(screen.getByTestId("open-page-state"));
  fireEvent.click(screen.getByText("New state"));
  return { say };
}
const button = () => screen.getByTestId("new-state-make").textContent;

it.each([
  ["claude", "Make it with Claude Code"],
  ["openai", "Make it with Codex"],
  ["openrouter", "Make it with OpenRouter"],
  ["fake", "Make it with Fake agent"],
  // Inspa hasn't said which one yet.
  [null, "Make it"],
])("New state with %s: %s", (agent, text) => {
  open(agent);
  expect(button()).toBe(text);
});

it("follows a switch to another agent", () => {
  const { say } = open("claude");
  act(() => say("openai"));
  expect(button()).toBe("Make it with Codex");
});
