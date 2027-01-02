import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { listSkills } from "@inspa/agents";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chooseEngine, createEngine, describeEngine, engineRules, listEngines, MAX_CHECKS, MAX_DESIGN_CHARS, newEngine, readEngine } from "./engine.js";
import { readHouseRules } from "./rules.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "inspa-engine-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const write = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
};

describe("the engine folder", () => {
  it("is Inspa's defaults without the folder, and adds nothing to what an agent is told", () => {
    const engine = readEngine(root);
    expect(engine).toEqual({ id: "standard", name: "Standard", review: "pages", off: [], checks: [], problems: [] });
    expect(engineRules(engine)).toBeUndefined();
    expect(readHouseRules(root)).toBeUndefined();
  });

  it("starts with working files, and keeps the ones that are there", () => {
    write("inspa/engine/checks/controls-work.md", "# Mine\n\nKeep this.\n");
    const made = createEngine(root);
    expect(made).toContain("inspa/engine/engine.json");
    expect(made).not.toContain("inspa/engine/checks/controls-work.md");
    expect(readFileSync(path.join(root, "inspa/engine/checks/controls-work.md"), "utf8")).toContain("Keep this.");
    const engine = readEngine(root);
    expect(engine.problems).toEqual([]);
    expect(engine.checks.map((c) => c.name)).toEqual(["Mine", "Empty and long content"]);
    expect(createEngine(root)).toEqual([]);
  });

  it("gives every agent the design rules and the memory, and lets their Allow lines through the check", () => {
    write("inspa/engine/DESIGN.md", "Headings are calm.\n- Allow `#FF6600` in charts\n");
    write("inspa/engine/memory.md", "Dates are written 3 May.");
    const rules = readHouseRules(root)!;
    expect(rules.text).toContain("Headings are calm.");
    expect(rules.allow).toEqual(["#ff6600"]);
    expect(rules.text).toContain("Dates are written 3 May.");
    write(".inspa/rules.md", "Buttons say what they do.");
    const both = readHouseRules(root)!;
    expect(both.text).toMatch(/Buttons say what they do\.[\s\S]*Headings are calm\./);
  });

  it("uses a DESIGN.md at the top of the project only when it lists the design's values", () => {
    write("DESIGN.md", "# How the parser works\n");
    expect(readEngine(root).design).toBeUndefined();
    write("DESIGN.md", "---\nname: Ledger\ncolors:\n  primary: '#123'\n---\nQuiet.\n");
    expect(readEngine(root).design?.file).toBe("DESIGN.md");
    write("inspa/engine/DESIGN.md", "Ours.");
    expect(readEngine(root).design?.file).toBe("inspa/engine/DESIGN.md");
  });

  it("is the project's own in a design, before it is committed, and the design's when the project has none", () => {
    const design = path.join(root, ".inspa/worktrees/designs/new-design");
    write(".inspa/worktrees/designs/new-design/inspa/engine/memory.md", "Old.");
    expect(readEngine(design).memory?.text).toBe("Old.");
    write("inspa/engine/memory.md", "New.");
    expect(readEngine(design).memory?.text).toBe("New.");
  });

  it("can be swapped, keeping the app's own design rules and memory", async () => {
    write("inspa/engine/DESIGN.md", "Calm.");
    write("inspa/engine/engine.json", '{ "review": "off" }');
    expect(readEngine(root)).toMatchObject({ id: "project", review: "off" });
    await chooseEngine(root, "careful");
    const careful = readEngine(path.join(root, ".inspa/worktrees/designs/a"));
    expect(careful).toMatchObject({ id: "careful", review: "always", design: { text: "Calm." }, problems: [] });
    expect(careful.checks).toHaveLength(3);
    expect(readFileSync(path.join(root, ".inspa/.gitignore"), "utf8")).toContain("*");
    await expect(chooseEngine(root, "../../etc")).rejects.toThrow("There is no engine");
  });

  it("makes one of your own from the one in use, with its skills listed while it is used", async () => {
    await chooseEngine(root, "careful");
    const { id, files } = await newEngine(root, " Brand  first! ");
    expect(id).toBe("brand-first");
    expect(files).toContain("inspa/engines/brand-first/checks/fits-in.md");
    expect(readEngine(root)).toMatchObject({ id, name: "Brand first!", review: "always" });
    expect(readEngine(root).checks).toHaveLength(3);
    expect(listEngines(root).map((e) => e.id)).toEqual([id, "standard", "careful", "quick"]);
    write(`inspa/engines/${id}/skills/voice/SKILL.md`, "---\nname: voice\ndescription: How we write\n---\nShort.");
    expect(listSkills(root).map((s) => s.name)).toEqual(["voice"]);
    await chooseEngine(root, "quick");
    expect(listSkills(root)).toEqual([]);
    await expect(newEngine(root, "Brand first")).rejects.toThrow("already an engine");
    await expect(newEngine(root, "standard")).rejects.toThrow("already an engine");
    await expect(newEngine(root, "!!")).rejects.toThrow("letter or number");
  });

  it("goes back to the usual one, and says so, when the one in use is gone", async () => {
    const { id } = await newEngine(root, "Gone");
    rmSync(path.join(root, "inspa/engines", id), { recursive: true });
    expect(readEngine(root)).toMatchObject({ id: "standard", problems: [expect.stringContaining("isn't in this project any more")] });
  });

  it("turns parts off, and says what it can't use", () => {
    write("inspa/engine/memory.md", "x");
    write("inspa/engine/engine.json", '{ "review": "sometimes", "off": ["memory", "undo"] }');
    const engine = readEngine(root);
    expect(engine.memory).toBeUndefined();
    expect(engine.review).toBe("pages");
    expect(engine.off).toEqual(["memory"]);
    expect(engine.problems).toHaveLength(2);
    write("inspa/engine/engine.json", "{ nope");
    expect(readEngine(root)).toMatchObject({ review: "pages", off: [], problems: [expect.stringContaining("isn't valid JSON")] });
    expect(describeEngine(root).join("\n")).toContain("isn't valid JSON");
  });

  it("caps what an agent is given", () => {
    write("inspa/engine/DESIGN.md", "a".repeat(MAX_DESIGN_CHARS + 1));
    for (let i = 0; i <= MAX_CHECKS; i++) write(`inspa/engine/checks/${String(i).padStart(2, "0")}.md`, "Holds.");
    const engine = readEngine(root);
    expect(engine.design).toMatchObject({ truncated: true });
    expect(engine.checks).toHaveLength(MAX_CHECKS);
    expect(engine.problems).toHaveLength(2);
  });
});
