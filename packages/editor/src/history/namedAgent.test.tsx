// @vitest-environment jsdom
// The places that say who builds something name the connected agent.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it } from "vitest";
import { createDocStore, type Frame } from "../doc.js";
import { MakePrototype } from "../drafts/MakePrototype.js";
import { NewPrototype } from "../drafts/PrototypeCard.js";
import { createSessionStore } from "../session.js";
import { EditorContext, type EditorCommands } from "../stores.js";
import { StageBar } from "../system/StageBar.js";
import { createViewStore } from "../view.js";
import { namedAgent } from "./turns.js";

afterEach(cleanup);

const page: Frame = { id: "inv", name: "Invoices", route: "/invoices", x: 0, y: 0, w: 900, h: 400, src: "about:blank" };

function show(agent: string | null, what: ReactNode) {
  const session = createSessionStore();
  const say = (to: string | null) => session.getState().mirror({ facts: { ...session.getState().facts, agent: to } });
  say(agent);
  const commands = { prompt: () => undefined, libraryEdits: { askForComponent: () => undefined } } as unknown as EditorCommands;
  render(<EditorContext value={{ session, doc: createDocStore({ frames: [page], loaded: true }), view: createViewStore({}), commands }}>{what}</EditorContext>);
  return say;
}

it.each([
  ["claude", "Claude Code", "Claude Code"],
  ["openai", "Codex", "Codex"],
  ["openrouter", "OpenRouter", "OpenRouter"],
  // Inspa hasn't said which one yet.
  ["default", "The AI", "the AI"],
  [null, "The AI", "the AI"],
])("%s is %s at the start of a sentence and %s inside one", (agent, start, inside) => {
  expect(namedAgent(agent, "start")).toBe(start);
  expect(namedAgent(agent)).toBe(inside);
});

it.each([
  ["openai", "Codex", "Codex"],
  [null, "The AI", "the AI"],
])("the library's New menu and its button with %s", (agent, start, inside) => {
  show(agent, <StageBar />);
  fireEvent.click(screen.getByTestId("library-new"));
  expect(screen.getByRole("menu").textContent).toContain(`${start} builds it from your styles`);
  fireEvent.click(screen.getByText("Ask for a component"));
  expect(screen.getByRole("button", { name: `Ask ${inside}` })).toBeTruthy();
});

it("a prototype's texts follow a switch to another agent", () => {
  const say = show(
    "claude",
    <>
      <NewPrototype frames={[page]} />
      <MakePrototype onClose={() => undefined} closing={false} />
    </>,
  );
  expect(document.body.textContent).toContain("Claude Code builds it with your components");
  act(() => say("openai"));
  expect(document.body.textContent).toContain("Codex builds it with your components");
  expect(screen.getByTestId("make-prototype-from").textContent).toContain("Let Codex pick");
});
