import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { editMotion, readMotion } from "./motion.js";

let root = "";
afterEach(() => rm(root, { recursive: true, force: true }));

async function project(files: Record<string, string>) {
  root = await mkdtemp(join(tmpdir(), "inspa-states-"));
  for (const [file, text] of Object.entries(files)) {
    await mkdir(join(root, file, ".."), { recursive: true });
    await writeFile(join(root, file), text);
  }
}
const read = (file: string) => readFile(join(root, file), "utf8");
const src = "src/B.tsx:2:24";

const MODULE = {
  "src/B.tsx": `import s from "./B.module.css";\nexport const B = () => <button className={s.b}>Go</button>;\n`,
  "src/B.module.css": ".b {\n  background-color: #eee;\n}\n",
};
const TAILWIND = {
  "package.json": `{ "dependencies": { "tailwindcss": "^4.0.0" } }`,
  "src/index.css": `@import "tailwindcss";\n`,
  "src/B.tsx": `\nexport const B = () => <button className="rounded-md bg-blue-600 text-sm hover:underline">Go</button>;\n`,
};

describe("what a state sets by itself", () => {
  const DECLS = [
    { prop: "background-color", value: "#112233" },
    { prop: "color", value: "#ffffff" },
    { prop: "border-width", value: "1px" },
    { prop: "box-shadow", value: "none" },
    { prop: "border-radius", value: "4px" },
    { prop: "opacity", value: "0.5" },
  ];
  const ALL = ["background-color", "color", "border", "box-shadow", "border-radius", "opacity"];

  it.each([
    ["a CSS module", MODULE, "src/B.module.css"],
    ["Tailwind", TAILWIND, "src/B.tsx"],
  ])("is written, read and taken back in %s, leaving the rest", async (_, files, written) => {
    await project(files);
    const before = await read(written);
    for (const state of ["hover", "active", "focusVisible"] as const) {
      await editMotion(root, { src, patch: { states: { [state]: DECLS } } });
      expect((await readMotion(root, src)).stateProps?.[state]).toEqual(ALL);
      await editMotion(root, { src, patch: { states: { [state]: DECLS.map((d) => ({ ...d, value: "" })) } } });
      expect((await readMotion(root, src)).stateProps?.[state] ?? []).toEqual([]);
    }
    expect((await read(written)).trim()).toBe(before.trim());
  });

  it("is refused where the element's own style wins over it", async () => {
    await project({ "src/B.tsx": `\nexport const B = () => <button style={{ backgroundColor: "red" }}>Go</button>;\n` });
    await expect(editMotion(root, { src, patch: { states: { hover: [{ prop: "background-color", value: "#000" }] } } })).rejects.toThrow(
      "set on the element itself",
    );
  });
});
