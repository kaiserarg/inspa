import { describe, expect, it } from "vitest";
import { AgentError, classifyAgentError, toAgentError, type AgentErrorKind, type AgentProvider } from "./errors.js";

/** Realistic failure text per provider and kind (#1222), as the SDKs/CLIs and our adapters word them. */
const CASES: Array<[AgentProvider, AgentErrorKind, string]> = [
  // Claude (Agent SDK / Claude Code)
  ["claude", "not-installed", "Inspa could not load @anthropic-ai/claude-agent-sdk, which ships with Inspa; its install looks incomplete."],
  [
    "claude",
    "not-installed",
    "Claude Code executable not found at /x/node_modules/@anthropic-ai/claude-agent-sdk/cli.js. Is options.pathToClaudeCodeExecutable set?",
  ],
  // #1390: what the SDK says in the desktop build (installed with --omit=optional), reproduced on the bundle layout.
  [
    "claude",
    "not-installed",
    "Native CLI binary for linux-x64 not found. Reinstall @anthropic-ai/claude-agent-sdk without --omit=optional, or set options.pathToClaudeCodeExecutable.",
  ],
  ["claude", "auth", "Claude run failed (error_during_execution): Invalid API key · Please run /login"],
  ["claude", "auth", 'API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth token has expired."}}'],
  ["claude", "plan-limit", "Claude run failed (error_during_execution): Claude AI usage limit reached|1762790400"],
  ["claude", "rate-limited", 'API Error: 429 {"type":"error","error":{"type":"rate_limit_error","message":"Number of requests has exceeded your rate limit"}}'],
  ["claude", "no-credit", "Credit balance is too low"],
  ["claude", "offline", "API Error: Unable to connect to API (ENOTFOUND)"],
  ["claude", "offline", "Claude run failed: API Error: Connection error."],
  ["claude", "model-unavailable", "There's an issue with the selected model (claude-nope). It may not exist or you may not have access to it."],
  ["claude", "other", "Claude run failed (error_max_turns): "],
  // Limits as Claude Code's error reference words them (code.claude.com/docs/en/errors).
  ["claude", "plan-limit", "Claude Code returned an error result: You've hit your session limit · resets 3:45pm"],
  ["claude", "plan-limit", "You've hit your weekly limit · resets Mon 12:00am"],
  ["claude", "plan-limit", "You've hit your limit · resets 3pm (Europe/London)"],
  ["claude", "plan-limit", "You've hit your monthly spend limit"],
  ["claude", "model-limit", "You've hit your Opus limit · resets 3:45pm"],
  ["claude", "model-limit", "You've hit your Sonnet limit · resets 3:45pm"],
  ["claude", "rate-limited", "API Error: Server is temporarily limiting requests (not your usage limit)"],
  ["claude", "rate-limited", "API Error: Request rejected (429)"],
  ["claude", "rate-limited", "API Error: Repeated 529 Overloaded errors. The API is at capacity — this is usually temporary. Try again in a moment."],
  ["claude", "rate-limited", "Opus is experiencing high load"],
  ["claude", "no-credit", "You're out of usage credits. /model to switch models."],
  // Codex's own words (codex-rs/protocol/src/error.rs).
  [
    "openai",
    "plan-limit",
    "OpenAI Codex run failed: You’ve hit your usage limit. To get more access now, send a request to your admin or try again at 3:36 PM.",
  ],
  ["openai", "plan-limit", "OpenAI Codex run failed: You hit your spend cap set in your workspace. Increase your spend cap to continue."],
  ["openai", "model-limit", "OpenAI Codex run failed: You’ve hit your usage limit for gpt-5.1-codex. Switch to another model now, or try again later."],
  ["openai", "rate-limited", "OpenAI Codex run failed: Selected model is at capacity. Please try a different model."],
  // Cursor, as users quote it; it has no reference page for these.
  ["cursor", "plan-limit", "Cursor run failed: You've hit your usage limit. Upgrade for more usage."],
  [
    "cursor",
    "model-limit",
    "Cursor run failed: Switch to Auto for more usage or set a Spend Limit to continue with Sonnet. Your usage limits will reset when your monthly cycle ends on 1/15/2027.",
  ],
  // OpenAI Codex (SDK + CLI)
  ["openai", "not-installed", "Unable to locate Codex CLI binaries. Ensure @openai/codex is installed."],
  ["openai", "not-installed", "spawn /x/codex ENOENT"],
  ["openai", "auth", "OpenAI Codex run failed: unexpected status 401 Unauthorized: Missing bearer or basic authentication in header"],
  ["openai", "auth", "OpenAI Codex run failed: Not logged in. Run `codex login` or set CODEX_API_KEY."],
  ["openai", "plan-limit", "OpenAI Codex run failed: You've hit your usage limit. Upgrade to Pro or try again in 2 hours."],
  ["openai", "rate-limited", "OpenAI Codex run failed: exceeded retry limit, last status: 429 Too Many Requests"],
  ["openai", "model-unavailable", "OpenAI Codex run failed: The model `gpt-9` does not exist or you do not have access to it."],
  ["openai", "model-unavailable", "OpenAI Codex run failed: model not found"],
  ["openai", "other", "OpenAI Codex changed ../evil.ts, which is outside the project (/x); refusing the result."],
  ["openai", "no-credit", "OpenAI Codex run failed: insufficient_quota: You exceeded your current quota"],
  ["openai", "offline", "OpenAI Codex run failed: stream disconnected before completion: error sending request"],
  // Cursor CLI
  ["cursor", "not-installed", "The Cursor CLI (cursor-agent or agent) is not installed or not on PATH."],
  ["cursor", "auth", "Cursor run failed: the CLI exited with code 1: Error: Authentication required. Please run 'agent login' first."],
  ["cursor", "auth", "Cursor run failed: the CLI exited with code 1: Invalid API key provided"],
  ["cursor", "plan-limit", "Cursor run failed: quota exceeded"],
  ["cursor", "plan-limit", "Cursor run failed: You've hit your usage limit for this billing cycle."],
  ["cursor", "model-unavailable", "Cursor run failed: the CLI exited with code 1: Cannot use this model: gpt-9. Available models: auto, sonnet-4.5"],
  ["cursor", "model-unavailable", "Cursor run failed: the CLI exited with code 2: boom: model not found."],
  ["cursor", "other", "Cursor run timed out after 600s; stopped it."],
];

describe("classifyAgentError (#1222)", () => {
  it.each(CASES)("%s: %s ← %s", (provider, kind, text) => {
    const got = classifyAgentError(provider, text);
    expect(got.kind).toBe(kind);
    if (kind === "other") expect(got.hint).toBeUndefined();
    else expect(got.hint).toMatch(/\S/);
  });

  it("gives each provider its own fix", () => {
    expect(classifyAgentError("claude", "Please run /login").hint).toBe("You are signed out of Claude Code. Sign in, then try again.");
    expect(classifyAgentError("openai", "401 Unauthorized").hint).toBe("You are signed out of Codex. Sign in, then try again.");
    expect(classifyAgentError("cursor", "401 Unauthorized").hint).toMatch(/signed out of Cursor/);
    expect(classifyAgentError("cursor", "not installed").hint).toMatch(/cursor\.com\/install/);
  });

  it("never tells a designer to run npm ci (#1390): Claude Code's fix is Get Claude Code", () => {
    for (const p of ["claude", "openai", "cursor"] as const) expect(classifyAgentError(p, "not installed").hint).not.toMatch(/npm ci/);
    expect(classifyAgentError("claude", "Native CLI binary for darwin-arm64 not found.").hint).toMatch(/Get Claude Code/);
  });

  it("reads an error's cause and ENOENT code", () => {
    const enoent = Object.assign(new Error("spawn failed"), { code: "ENOENT" });
    expect(classifyAgentError("cursor", new Error("could not start", { cause: enoent })).kind).toBe("not-installed");
  });
});

describe("toAgentError", () => {
  it("keeps the message and cause, and passes AbortError and AgentError through", () => {
    const raw = new Error("Not logged in");
    const wrapped = toAgentError("openai", raw) as AgentError;
    expect(wrapped).toBeInstanceOf(AgentError);
    expect(wrapped).toMatchObject({ message: "Not logged in", kind: "auth", provider: "openai", cause: raw });
    expect(toAgentError("claude", wrapped)).toBe(wrapped);
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    expect(toAgentError("claude", abort)).toBe(abort);
  });
});
