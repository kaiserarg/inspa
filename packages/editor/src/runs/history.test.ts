import { expect, it } from "vitest";
import { historyOf } from "./history.js";

const at = "2026-12-29T05:00:00.000Z";
const code = (added: number, diff = "@@ -1 +1 @@\n+x") => ({ added, removed: 0, diff });

it("lists what the agent thought, said, read and changed in order", () => {
  const rows = historyOf([
    { at, activity: "Looking for the page", kind: "thought" },
    { at, activity: "src/InvoicesPage.tsx\nsrc/ui/StatusPill.tsx", kind: "plan" },
    { at, activity: "Read src/InvoicesPage.tsx" },
    { at, activity: "Read src/ui/StatusPill.tsx" },
    { at, activity: "I'll change the pill.", kind: "said" },
    { at, activity: "Edited src/ui/StatusPill.tsx", file: "src/ui/StatusPill.tsx", code: code(2) },
    { at, activity: "Run npx tsc" },
  ]);
  expect(rows.map((r) => [r.kind, r.text])).toEqual([
    ["thought", "Looking for the page"],
    ["plan", "Planned to change the Invoices page and the status pill"],
    ["look", "Looked at the Invoices page and the status pill"],
    ["said", "I'll change the pill."],
    ["code", "Changed the status pill"],
    ["check", "Ran a quick check"],
  ]);
  expect(rows[2]).toMatchObject({ raw: ["src/InvoicesPage.tsx", "src/ui/StatusPill.tsx"] });
  expect(rows[5]).toMatchObject({ raw: ["Run npx tsc"] });
});

it("makes several writes to one file in a row one change", () => {
  const file = "src/ui/StatusPill.tsx";
  const edit = { at, activity: `Edited ${file}`, file };
  expect(
    historyOf([
      { ...edit, code: code(2) },
      { ...edit, code: code(3, "") },
      { ...edit, file: "src/A.tsx", code: code(1) },
    ]),
  ).toMatchObject([
    { kind: "code", added: 5, diffs: ["@@ -1 +1 @@\n+x"] },
    { kind: "code", added: 1 },
  ]);
});

it("says the last step as still happening only while it works", () => {
  const steps = [{ at, activity: "Edited src/ui/StatusPill.tsx", file: "src/ui/StatusPill.tsx" }];
  expect(historyOf(steps, true)[0]!.text).toBe("Changing the status pill");
  expect(historyOf(steps)[0]!.text).toBe("Changed the status pill");
});
