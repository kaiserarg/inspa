// A unit test in scripts/, so CI runs it whatever changed: every link to the docs names a page, and a heading, that site/docs has.
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The id the site gives a heading (site/build.mjs). */
const slug = (heading) =>
  heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** What is wrong with a link to a docs page, or null. */
function broken(page, section) {
  const file = `${ROOT}site/docs/${page}.md`;
  if (!existsSync(file)) return `site/docs has no ${page}.md`;
  if (!section) return null;
  const prose = readFileSync(file, "utf8").replace(/^```[\s\S]*?^```/gm, "");
  const ids = [...prose.matchAll(/^#{2,6} (.+)$/gm)].map((m) => slug(m[1].replace(/<!--.*?-->/g, "").trim()));
  return ids.includes(section) ? null : `site/docs/${page}.md has no heading #${section}`;
}

/** The links written in a file: full addresses, and calls of docsUrl with their names spelled out. */
const links = (text) => [
  ...[...text.matchAll(/inspa\.app\/docs\/([\w-]+)(?:\.(?:html|md))?(?:#([\w-]+))?/g)].map((m) => [m[1], m[2]]),
  ...[...text.matchAll(/\bdocsUrl\("([^"]+)"(?:, "([^"]+)")?\)/g)].map((m) => [m[1], m[2]]),
];

const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })
  .split("\0")
  .filter((f) => /\.([cm]?[jt]sx?|json|md|rs|ya?ml|html)$/.test(f) && f !== "scripts/docs-links.test.mjs" && existsSync(ROOT + f));

describe("the links to the docs", () => {
  it.each([
    ["a page that exists", "cli", undefined, true],
    ["a heading that exists", "designs", "undo", true],
    ["a page that doesn't", "testing", undefined, false],
    ["a heading that doesn't", "designs", "redo-twice", false],
  ])("knows %s", (_, page, section, fine) => {
    expect(broken(page, section) === null).toBe(fine);
  });

  it("finds both ways of writing a link", () => {
    const text = `see https://inspa.app/docs/security.html#on-your-computer, and docsUrl("cli")`;
    expect(links(text)).toEqual([
      ["security", "on-your-computer"],
      ["cli", undefined],
    ]);
  });

  it("names only pages and headings that site/docs has, everywhere in the repository", () => {
    const wrong = files.flatMap((f) =>
      links(readFileSync(ROOT + f, "utf8"))
        .map(([page, section]) => broken(page, section))
        .filter(Boolean)
        .map((why) => `${f}: ${why}`),
    );
    expect(wrong).toEqual([]);
  });

  it("gives every Help answer a page that has it", () => {
    // The answers name their page and heading as fields, so the scan above doesn't see them.
    const source = readFileSync(`${ROOT}packages/editor/src/help/topics.ts`, "utf8");
    const named = [...source.matchAll(/\bpage: "([^"]+)",(?:\s+section: "([^"]+)",)?/g)];
    expect(named.length).toBeGreaterThan(0);
    expect(named.length).toBe(source.match(/\bq: "/g).length);
    expect(named.map((m) => broken(m[1], m[2])).filter(Boolean)).toEqual([]);
  });
});
