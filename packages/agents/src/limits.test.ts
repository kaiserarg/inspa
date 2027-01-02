import { describe, expect, it } from "vitest";
import { AgentError, classifyAgentError, toAgentError } from "./errors.js";
import { limitEndsFrom, seenLimit, withSeenLimit } from "./limits.js";

/** Friday 1 January 2027, 13:00 UTC. */
const NOW = Date.parse("2027-01-01T13:00:00Z");

describe("when a limit ends, as the agent said it", () => {
  it.each([
    ["You've hit your session limit · resets 3:45pm (UTC)", "2027-01-01T15:45:00.000Z"],
    ["You've hit your session limit · resets 9am (UTC)", "2027-01-02T09:00:00.000Z"],
    ["You've hit your limit · resets 3pm (America/New_York)", "2027-01-01T20:00:00.000Z"],
    ["You've hit your weekly limit · resets Mon 12:00am (UTC)", "2027-01-04T00:00:00.000Z"],
    ["You've hit your weekly limit · resets Jan 9 at 12am (Europe/Paris)", "2027-01-08T23:00:00.000Z"],
    ["You've hit your usage limit. or try again at Apr 30th, 2026 11:21 AM.", new Date(2026, 3, 30, 11, 21).toISOString()],
    ["Claude AI usage limit reached|1762790400", "2025-11-10T16:00:00.000Z"],
    ["You've hit your usage limit. Upgrade to Pro or try again in 2 hours.", "2027-01-01T15:00:00.000Z"],
    ["Try again in 1 day 23 hours 37 minutes.", "2027-01-03T12:37:00.000Z"],
    ["Your usage limits will reset when your monthly cycle ends on 1/15/2027.", "2027-01-15"],
  ])("%s", (text, ends) => {
    expect(limitEndsFrom(text, NOW)).toBe(ends);
  });

  it("reads a time without a zone as this computer's, which the agent runs on", () => {
    const now = new Date(2027, 0, 1, 13, 0).getTime();
    expect(limitEndsFrom("resets 3:45pm", now)).toBe(new Date(2027, 0, 1, 15, 45).toISOString());
  });

  it("keeps a time said a moment ago as today's", () => {
    expect(limitEndsFrom("resets 1pm (UTC)", NOW + 30_000)).toBe("2027-01-01T13:00:00.000Z");
  });

  it.each([
    "You've hit your usage limit. Try again later.",
    "You've hit your monthly spend limit",
    "resets soon",
    "resets 25pm",
    "resets 3pm (Mars/Olympus)",
    "ends on 13/40/2027",
    "try again in a while",
  ])("never guesses: %s", (text) => {
    expect(limitEndsFrom(text, NOW)).toBeUndefined();
  });

  it("goes with the failure, and only with a limit", () => {
    const e = toAgentError("claude", new Error("You've hit your session limit · resets 3pm")) as AgentError;
    expect(e.limitEnds).toMatch(/^\d{4}-/);
    expect(classifyAgentError("claude", "429 Too Many Requests, try again in 2 seconds", NOW).limitEnds).toBeUndefined();
  });

  it("takes what Claude Code reported about the refusal over its words", () => {
    const event = (rateLimitType: string, status = "rejected") => ({
      type: "rate_limit_event",
      rate_limit_info: { status, rateLimitType, resetsAt: NOW / 1000 + 3600 },
    });
    const classify = (text: string, msg: unknown) => classifyAgentError("claude", withSeenLimit(new Error(text), seenLimit(msg)), NOW);
    expect(classify("API Error: 429", event("five_hour"))).toMatchObject({ kind: "plan-limit", limitEnds: "2027-01-01T14:00:00.000Z" });
    expect(classify("API Error: 429", event("seven_day_opus")).kind).toBe("model-limit");
    expect(classify("You've hit your session limit · resets 3:45pm", event("five_hour")).limitEnds).toBe("2027-01-01T14:00:00.000Z");
    expect(classify("429 rate limit", event("five_hour", "allowed_warning")).kind).toBe("rate-limited");
    expect(classify("Server is temporarily limiting requests (not your usage limit)", event("five_hour")).kind).toBe("rate-limited");
    expect(classify("Please run /login", event("five_hour")).kind).toBe("auth");
  });
});
