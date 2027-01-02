import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DOWNLOADS, forVersion, VERSION, withDownloads } from "../site/release.mjs";

const DOCS = new URL("../site/docs/", import.meta.url);

describe("a docs page for one version", () => {
  const block = "Start.\n\n<!-- from 0.3.0 -->\nNew.\n\n<!-- end -->\n<!-- before 0.3.0 -->\nOld.\n\n<!-- end -->\nEnd.\n";
  const inline = "Kept on <!-- before 0.3.0 -->A<!-- end --><!-- from 0.3.0 -->B<!-- end -->\nNext";

  it.each([
    ["the version before", "0.2.29", "Start.\n\nOld.\n\nEnd.\n", "Kept on A\nNext"],
    ["that version", "0.3.0", "Start.\n\nNew.\n\nEnd.\n", "Kept on B\nNext"],
    ["a later one, counted as numbers", "0.10.0", "Start.\n\nNew.\n\nEnd.\n", "Kept on B\nNext"],
  ])("%s", (_, version, blocks, line) => {
    expect(forVersion(block, version, "page")).toBe(blocks);
    expect(forVersion(inline, version, "page")).toBe(line);
  });

  it.each(["<!-- from 0.3.0 -->never closed", "<!-- since 0.3.0 -->x<!-- end -->", "<!-- from 0.3.0 -->a<!-- before 0.4.0 -->b<!-- end --><!-- end -->"])(
    "refuses %s",
    (text) => {
      expect(() => forVersion(text, "0.2.29", "page")).toThrow(/docs\/page\.md/);
    },
  );

  it("holds for every page, in this version and a far later one", () => {
    for (const name of readdirSync(DOCS).filter((f) => f.endsWith(".md"))) {
      const text = readFileSync(new URL(name, DOCS), "utf8");
      for (const version of [VERSION, "999.0.0"]) expect(() => forVersion(text, version, name)).not.toThrow();
    }
  });
});

it("links to the files that release.yml makes", () => {
  const workflow = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8");
  expect(workflow).toContain("out/Inspa-$VERSION-windows-x64-setup.exe");
  expect(workflow).toContain("out/Inspa-$VERSION-macos-${{ matrix.arch }}.dmg");
  for (const arch of ["arm64", "x64"]) expect(workflow).toContain(`kind: mac, arch: ${arch} }`);
  const at = `https://github.com/kaiserarg/inspa/releases/download/v${VERSION}/Inspa-${VERSION}-`;
  expect(DOWNLOADS).toMatchObject({ windows: `${at}windows-x64-setup.exe`, "mac-apple": `${at}macos-arm64.dmg`, "mac-intel": `${at}macos-x64.dmg` });
  expect(withDownloads("{{version}} {{mac-intel}} {{other}}")).toBe(`${VERSION} ${at}macos-x64.dmg {{other}}`);
});
