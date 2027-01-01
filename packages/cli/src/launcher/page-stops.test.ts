import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { pageStops } from "./setup.js";

const dir = mkdtempSync(path.join(tmpdir(), "page-stops-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("how often the desktop app's page stopped", () => {
  it("is what the shell wrote in the run's folder, else nothing", () => {
    expect(pageStops(undefined)).toBe(0);
    expect(pageStops(dir)).toBe(0);
    for (const [written, read] of [
      ["2", 2],
      ["", 0],
      ["-1", 0],
      ["1.5", 0],
      ["many", 0],
    ] as const) {
      writeFileSync(path.join(dir, "page-stops"), written);
      expect(pageStops(dir), written).toBe(read);
    }
  });
});
