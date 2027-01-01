import { describe, expect, it } from "vitest";
import type { Step } from "../session.js";
import { editsForChat, editTitle, handEdits, undoAllSteps } from "./edits.js";

const step = (n: number, over: Partial<Step>): Step => ({ n, label: "", kind: "inspector", route: "/invoices", ...over });
const page = (r: string) => (r === "/invoices" ? "Invoices" : undefined);

describe("Your edits", () => {
  const steps = [
    step(1, { prompt: editTitle("Button", "Fill", "accent", "ink") }),
    step(2, { kind: "prompt", prompt: "Make it calmer" }),
    step(3, { prompt: editTitle("Button", "Corners", "Medium", "Full") }),
    step(4, { prompt: editTitle("Button", "Fill", "ink", "danger") }),
    step(5, { prompt: ".card width: 10px → var(--space-5) (Card.css)", src: "src/Card.tsx:3:4" }),
    step(6, { kind: "text", prompt: 'Change the text "Hi" to "Hello"', component: "h1" }),
  ];

  it("lists what was made by hand by thing and page, one row a property", () => {
    expect(handEdits(steps, 6, page)).toEqual([
      {
        title: "Button on Invoices",
        edits: [
          { steps: [1, 4], label: "Fill", before: "accent", after: "danger", route: "/invoices" },
          { steps: [3], label: "Corners", before: "Medium", after: "Full", route: "/invoices" },
        ],
      },
      { title: "Card on Invoices", edits: [{ steps: [5], label: "Width", before: "10px", after: "space-5", src: "src/Card.tsx:3:4", route: "/invoices" }] },
      { title: "h1 on Invoices", edits: [{ steps: [6], label: 'Change the text "Hi" to "Hello"', before: null, after: null, route: "/invoices" }] },
    ]);
  });

  it("leaves out what was undone, by Undo or by a revert", () => {
    const later = [...steps, step(7, { kind: "revert", reverts: [3] })];
    expect(handEdits(later, 7, page)[0]!.edits.map((e) => e.label)).toEqual(["Fill"]);
    expect(handEdits(steps, 1, page).flatMap((g) => g.edits)).toHaveLength(1);
  });

  it("Undo all takes the undos back with the edits, and never a chat's change", () => {
    const later = [...steps, step(7, { kind: "revert", reverts: [3] }), step(8, { kind: "revert", reverts: [2] })];
    expect(undoAllSteps(later, 8, [1, 4])).toEqual([1, 3, 4, 7]);
  });

  it("holds only what was done since the last Keep, and Undo all leaves the rest", () => {
    const timed = [
      ...steps.map((s) => ({ ...s, at: s.n * 10 })),
      step(7, { at: 70, kind: "revert", reverts: [3] }),
      step(8, { at: 80, kind: "revert", reverts: [6] }),
    ];
    expect(handEdits(timed, 8, page, { since: 30 }).flatMap((g) => g.edits.map((e) => e.steps))).toEqual([[4], [5]]);
    expect(undoAllSteps(timed, 8, [4, 5], 30)).toEqual([4, 5, 6, 8]);
  });

  it("lists an edit that waits for the chat apart from the one in the code, and tells the agent which is which", () => {
    const waiting = [
      { id: 1, title: editTitle("Button", "Fill", "danger", "red"), ask: "Set the fill.", route: "/invoices" },
      { id: 2, title: editTitle("Button", "Fill", "danger", "blue"), ask: "Set the fill\nto blue.", route: "/invoices" },
    ];
    const groups = handEdits([{ ...steps[3]!, src: "src/Button.tsx:3:4" }], 4, page, { waiting });
    expect(groups).toEqual([
      {
        title: "Button on Invoices",
        edits: [
          { steps: [4], label: "Fill", before: "ink", after: "danger", src: "src/Button.tsx:3:4", route: "/invoices" },
          { steps: [], waiting: [1, 2], label: "Fill", before: "danger", after: "blue", route: "/invoices" },
        ],
      },
    ]);
    const said = editsForChat(groups, waiting.slice(1));
    expect(said).toContain("in the code already:\n- Button on Invoices: Fill, ink to danger (src/Button.tsx:3:4)");
    expect(said).toContain(
      "not in the code yet. Make each one, and nothing else on those elements:\n- Button · Fill · danger → blue\n  Set the fill\n  to blue.",
    );
  });
});
