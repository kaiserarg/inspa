import { describe, expect, it } from "vitest";
import { ERROR_LINE_MAX, errorLine, failureKind, failureWhere, failureWords, fixPrompt, limitEnd, type FailureKind } from "./failure.js";

describe("a message that didn't work", () => {
  it("is told by what the server says, else by the error", () => {
    expect(failureKind({ kind: "auth", error: "Not logged in" })).toBe("auth");
    expect(failureKind({ kind: "other", reason: "timeout" })).toBe("timeout");
    expect(failureKind({ error: "Failed to fetch" })).toBe("lost");
    expect(failureKind({ kind: "other", error: "exited with code 1" })).toBe("crashed");
    expect(failureKind({ error: "Type error", held: true })).toBe("undone");
  });

  it("says one thing to do, in plain words", () => {
    const kinds: FailureKind[] = [
      "not-installed",
      "auth",
      "no-credit",
      "plan-limit",
      "model-limit",
      "rate-limited",
      "model-unavailable",
      "offline",
      "timeout",
      "lost",
      "undone",
      "crashed",
    ];
    for (const k of kinds) {
      const w = failureWords(k, "Codex");
      const text = `${w.title} ${w.todo} ${w.label}`;
      expect(text).not.toMatch(/\b(merge|branch|commit|ref|pull|push|PR|CLI|code|file|run|error|exit)\b|—/i);
      expect(text).not.toMatch(/Claude/);
    }
    expect(failureWords("auth")).toMatchObject({ next: "agents", label: "Sign in" });
    expect(failureWords("undone").next).toBe("fix");
  });

  it("tells a plan's limit, a model's limit and a busy service apart", () => {
    const end = { when: "at 3:45 PM", over: false };
    expect(failureWords("plan-limit", "Claude", end)).toMatchObject({ todo: "It ends at 3:45 PM. Your message is kept to send again then.", next: "retry" });
    expect(failureWords("plan-limit").todo).toBe("Try again once it resets, or use another agent.");
    expect(failureWords("model-limit", "Codex")).toMatchObject({ next: "agents", label: "Choose another model" });
    expect(failureWords("rate-limited", "Codex")).toMatchObject({ title: "Codex is busy right now.", next: "retry" });
    for (const k of ["plan-limit", "model-limit", "rate-limited"] as const) expect(failureWords(k).meanwhile).toBe("You can still edit the page by hand.");
    expect(failureWords("offline").meanwhile).toBeUndefined();
  });

  it("says when a limit ends in the person's own time", () => {
    const now = new Date(2027, 0, 1, 13, 0);
    expect(limitEnd(new Date(2027, 0, 1, 15, 45).toISOString(), now, "en-US")).toEqual({ when: "at 3:45 PM", over: false });
    expect(limitEnd(new Date(2027, 0, 4, 0, 0).toISOString(), now, "en-US")).toEqual({ when: "on Monday, January 4 at 12:00 AM", over: false });
    expect(limitEnd("2027-01-15", now, "en-US")).toEqual({ when: "on Friday, January 15", over: false });
    expect(limitEnd(new Date(2027, 0, 1, 9, 0).toISOString(), now, "en-US")?.over).toBe(true);
    expect(limitEnd(undefined, now)).toBeUndefined();
    expect(limitEnd("soon", now)).toBeUndefined();
    expect(failureWords("plan-limit", "Claude", { when: "at 9:00 AM", over: true }).todo).toBe("It ended at 9:00 AM. Try again.");
  });

  it("says where the page is", () => {
    expect(failureWhere({})).toBe("Nothing changed.");
    expect(failureWhere({ held: true })).toBe("Your page hasn't changed.");
    expect(failureWhere({ left: ["src/billing/InvoiceTable.tsx"] })).toBe("It changed some of your app before it stopped.");
  });

  it("Fix it attaches the error to a new prompt", () => {
    expect(fixPrompt({ prompt: "Overdue rows louder", error: "TypeError: x\nstack" })).toBe('Fix this error from "Overdue rows louder": TypeError: x');
    expect(fixPrompt({ prompt: "Overdue rows louder" })).toBe('Fix what went wrong in "Overdue rows louder"');
    expect(errorLine(`\n${"x".repeat(400)}`)).toHaveLength(ERROR_LINE_MAX);
  });
});
