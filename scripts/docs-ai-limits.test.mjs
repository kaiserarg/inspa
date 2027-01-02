// What the docs say the AI in the chat can't do has to hold for each AI. Claude Code has no shell here
// (DISALLOWED_TOOLS in packages/agents/src/claude-tools.ts). Codex and Cursor do, inside a sandbox of their own
// (the top of openai.ts and cursor.ts beside it).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (page) => readFileSync(join(ROOT, page), "utf8");
const PAGES = ["README.md", "SECURITY.md", ...readdirSync(join(ROOT, "site/docs")).map((f) => `site/docs/${f}`)].filter((f) => f.endsWith(".md"));

const NO_COMMANDS = /(?:can't|cannot|can not|never|doesn't) (?:let it )?run(?:s)? (?:any )?commands|has no (?:terminal|shell)/i;

/** The paragraphs that say the AI runs no commands without saying which AI that is. */
const claimsForEveryAi = (markdown) => markdown.split(/\n\s*\n/).filter((p) => NO_COMMANDS.test(p) && !/\bClaude\b/.test(p));

/** The text under the heading `title`, up to the next heading. */
const section = (markdown, title) => markdown.split(/^#+ /m).find((s) => s.startsWith(`${title}\n`)) ?? "";

describe("what the docs say the AI can't do", () => {
  it.each([
    ["for every AI", "It can't run commands or browse the web.", 1],
    ["for every AI, in other words", "It has no terminal and no web access.", 1],
    ["for Claude", "With Claude, it has no terminal.", 0],
    ["in another paragraph than Claude's name", "Claude is an AI.\n\nIt can't run commands.", 1],
  ])("finds a claim %s", (_, markdown, found) => {
    expect(claimsForEveryAi(markdown)).toHaveLength(found);
  });

  it.each(PAGES)("%s doesn't say that every AI runs no commands", (page) => {
    expect(claimsForEveryAi(read(page)), "Only Claude, and the services that run through Claude Code, have no shell.").toEqual([]);
  });

  it.each([
    ["README.md", "Your agent"],
    ["SECURITY.md", "2. What the coding agent may do"],
    ["site/docs/security.md", "What the AI can do"],
    ["site/docs/agents.md", "What it can and can't do"],
    ["site/docs/chat.md", "Permissions"],
    ["site/docs/for-engineers.md", "What the AI may do"],
  ])("%s says under %s that Codex and Cursor run commands, and can read outside the project", (page, title) => {
    const text = section(read(page), title);
    expect(text).toMatch(/Codex and Cursor can (?:also )?run commands/);
    expect(text).toMatch(/Codex[^.]*can read files outside (?:your|the) project/);
  });
});
