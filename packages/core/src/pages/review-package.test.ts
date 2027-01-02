/** A design in one file: written from real builds and read back, and everything a stranger's file is refused for. */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { fakeSecret } from "../../test-secrets.js";
import { staysInside } from "../export/unzip.js";
import { zipOf } from "../export/project.js";
import {
  readReviewPackage,
  REVIEW_MANIFEST_FILE,
  REVIEW_PACKAGE_LIMITS,
  type ReviewPackageProblem,
  reviewPackagePath,
  writeReviewPackage,
  type WriteReviewPackageOptions,
} from "./review-package.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const dirs: string[] = [];
/** Under examples/ (git-ignored `.e2e-*`), so that an app there finds the workspace's own vite, next and react. */
function folder(files: Record<string, string>, parent = tmpdir()): string {
  const dir = mkdtempSync(path.join(parent, ".e2e-review-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
const app = (files: Record<string, string>) => folder(files, path.join(repoRoot, "examples"));
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const id = "abcdefghij234567abcd";
const design = { id, version: 3, title: "Calmer checkout", by: "Dana", note: "Is the total clear?\nThanks!", at: new Date("2026-05-04T10:00:00.000Z") };
const said = { format: 1, ...design, at: "2026-05-04T10:00:00.000Z" };
const html = (body: string) => `<!doctype html><html><head><title>Shop</title></head><body>${body}</body></html>`;

/** Writes a package and reads it back; what comes out is checked against what the writer says it put in. */
async function roundTrip(opts: Omit<WriteReviewPackageOptions, keyof typeof design>) {
  const made = await writeReviewPackage({ ...design, env: new Map(), ...opts });
  if (!made.ok) throw new Error(made.message);
  const read = await readReviewPackage(made.data);
  expect(read.manifest).toEqual(made.manifest);
  return { ...read, leftOut: made.leftOut, text: (file: string) => read.files.find((f) => f.path === file)?.data.toString() };
}

describe("writing a package and reading it back", () => {
  it("a Vite app", async () => {
    const root = app({
      "package.json": JSON.stringify({ name: "shop", private: true, type: "module", devDependencies: { vite: "*" } }),
      "vite.config.js": "export default {};\n",
      "index.html": html('<main></main><script type="module" src="/main.js"></script>'),
      "main.js": 'document.querySelector("main").textContent = "The shop";\n',
      "public/dot.bin": "\0\u0001é",
    });
    const { manifest, files, text } = await roundTrip({
      root,
      frames: [
        { name: "Shop", route: "/" },
        { name: "Cart, empty", route: "/cart", search: "?state=empty", width: 390, height: 844 },
      ],
    });
    expect(manifest).toEqual({
      ...said,
      kind: "spa",
      pages: [
        { name: "Shop", src: "app/index.html?inspa-route=%2F", width: 1280, height: 800 },
        { name: "Cart, empty", src: "app/index.html?state=empty&inspa-route=%2Fcart", width: 390, height: 844 },
      ],
    });
    expect(text("app/index.html")).toContain("data-inspa-snapshot");
    expect(text("app/dot.bin")).toBe("\0\u0001é");
    expect(files.some((f) => /^app\/assets\/.*\.js$/.test(f.path) && f.data.includes("The shop"))).toBe(true);
  }, 60_000);

  it("a Next.js app, built for the path its package is shown at", async () => {
    const root = app({
      "package.json": JSON.stringify({ name: "shop", private: true, dependencies: { next: "*", react: "*", "react-dom": "*" } }),
      "next.config.mjs": "export default {};\n",
      "app/layout.jsx": "export default ({ children }) => <html><body>{children}</body></html>;\n",
      "app/page.jsx": "export default () => <h1>The shop</h1>;\n",
      "app/cart/page.jsx": "export default () => <h1>The cart</h1>;\n",
    });
    const { manifest, text, leftOut } = await roundTrip({
      root,
      frames: [
        { name: "Shop", route: "/" },
        { name: "Cart", route: "/cart" },
        { name: "Gone", route: "/gone" },
      ],
    });
    expect(manifest).toMatchObject({ kind: "next", pages: [{ src: "app/" }, { src: "app/cart/" }] });
    expect(leftOut).toEqual(["Gone"]);
    expect(text("app/cart/index.html")).toContain("The cart");
    expect(reviewPackagePath(manifest)).toBe(`/s/${id}-3/`);
    expect(text("app/cart/index.html")).toContain(`src="${reviewPackagePath(manifest)}app/_next/`);
  }, 180_000);

  it("a plain HTML project, without a note", async () => {
    const root = folder({});
    cpSync(path.join(repoRoot, "templates/html-css"), root, { recursive: true });
    writeFileSync(path.join(root, "über uns.html"), html("Hallo"));
    const { manifest, text } = await roundTrip({
      root,
      frames: [
        { name: "Home", route: "/" },
        { name: "Über uns", route: "/%C3%BCber%20uns" },
      ],
      ...{ note: undefined },
    });
    expect(manifest).toMatchObject({ kind: "pages", pages: [{ src: "app/index.html" }, { src: "app/%C3%BCber%20uns.html" }] });
    expect("note" in manifest).toBe(false);
    expect(text("app/über uns.html")).toContain("Hallo");
  });
});

describe("what isn't written", () => {
  const key = fakeSecret("stripe-live", "plantedKey123");
  const write = (over: Partial<WriteReviewPackageOptions>, files: Record<string, string> = { "index.html": html("Hi") }) =>
    writeReviewPackage({ ...design, root: folder(files), frames: [{ name: "Home", route: "/" }], env: new Map(), ...over });

  it.each<[string, Partial<WriteReviewPackageOptions>, Record<string, string>?]>([
    ["in the build", {}, { "index.html": html(key) }],
    ["in the note", { note: `Use\n${key}` }],
    ["in the title", { title: key }],
    ["in a page's name", { frames: [{ name: key, route: "/" }] }],
    ["in a page's query", { frames: [{ name: "Home", route: "/", search: `?k=${key}` }] }],
    ["from the app's settings", { note: "try planted-4711-value", env: new Map([["VITE_KEY", "planted-4711-value"]]) }],
  ])("a key %s", async (_, over, files) => {
    const r = await write(over, files);
    if (r.ok) throw new Error("expected a refusal");
    expect(r.findings.length).toBeGreaterThan(0);
    expect(r.message).not.toContain("planted");
  });

  it("an app's name is no key, though a setting holds it too", async () => {
    expect((await write({ title: "Ledgerly, calmer", env: new Map([["VITE_APP_NAME", "Ledgerly"]]) })).ok).toBe(true);
  });

  it.each<[RegExp, Partial<WriteReviewPackageOptions>]>([
    [/title/, { title: " " }],
    [/who made/, { by: "" }],
    [/note/, { note: "x".repeat(10_001) }],
    [/whole number/, { version: 0 }],
    [/id/, { id: "../../../../etc/passw" }],
    [/name/, { frames: [{ name: "", route: "/" }] }],
    [/size/, { frames: [{ name: "Home", route: "/", width: Number.NaN }] }],
    [/up to 500 pages/, { frames: Array.from({ length: 501 }, () => ({ name: "Home", route: "/" })) }],
  ])("says what is wrong: %s", async (message, over) => {
    await expect(write(over)).rejects.toThrow(message);
  });

  it("a file whose name wouldn't be read again, and too many files", async () => {
    const built = (names: string[]) => async (out: string) => {
      mkdirSync(out, { recursive: true });
      for (const n of ["index.html", ...names]) writeFileSync(path.join(out, n), "<html></html>");
    };
    if (process.platform !== "win32") await expect(write({ build: built(["a:b.txt"]) })).rejects.toThrow(/Rename it/);
    await expect(write({ build: built(Array.from({ length: REVIEW_PACKAGE_LIMITS.files }, (_, i) => `${i}.txt`)) })).rejects.toThrow(/too large/);
  });
});

interface Entry {
  name: string;
  data?: string | Buffer;
  /** The Unix mode in the list. */
  mode?: number;
  /** What the list says of its size, when that isn't true. */
  size?: number;
  /** The name in front of the file, when it isn't the one in the list. */
  localName?: string;
  flags?: number;
  method?: number;
  crc?: number;
}

/** A zip with whatever is asked for in it, as a stranger could write one. */
function zip(entries: Entry[]): Buffer {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const e of entries) {
    const raw = Buffer.from(e.data ?? "");
    const body = deflateRawSync(raw);
    const name = Buffer.from(e.name);
    const localName = Buffer.from(e.localName ?? e.name);
    const both = Buffer.alloc(22);
    both.writeUInt16LE(20, 0);
    both.writeUInt16LE(0x0800 | (e.flags ?? 0), 2);
    both.writeUInt16LE(e.method ?? 8, 4);
    both.writeUInt32LE(e.crc ?? crc32(raw), 10);
    both.writeUInt32LE(body.length, 14);
    both.writeUInt32LE(e.size ?? raw.length, 18);
    const lengths = (n: Buffer) => Buffer.from([n.length & 255, n.length >> 8, 0, 0]);
    const head = Buffer.alloc(14);
    head.writeUInt32LE(((e.mode ?? 0) << 16) >>> 0, 6);
    head.writeUInt32LE(at, 10);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), both, lengths(localName), localName, body]);
    list.push(Buffer.from("PK\x01\x02\x14\x03", "latin1"), both, lengths(name), head, name);
    parts.push(local);
    at += local.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}

const page = { name: "Home", src: "app/index.html", width: 1280, height: 800 };
const good = { ...said, kind: "pages", pages: [page] };
const manifest = (over: object = {}): Entry => ({ name: REVIEW_MANIFEST_FILE, data: JSON.stringify({ ...good, ...over }) });
const index: Entry = { name: "app/index.html", data: html("Hi") };

describe("reading a stranger's file", () => {
  const SENTENCE: Record<ReviewPackageProblem, RegExp> = {
    broken: /^This file isn't a design from Inspa, or it's damaged\. Ask for it again\.$/,
    newer: /^This design was made with a newer version of Inspa\. Update Inspa, then open it again\.$/,
    unsafe: /^Inspa didn't open this design, because .+\.$/,
    large: /^This design is too large to open\. Inspa opens designs of up to 5,000 files and 200 MB\.$/,
  };
  const refused = async (from: string | Uint8Array, problem: ReviewPackageProblem) => {
    await expect(readReviewPackage(from)).rejects.toMatchObject({ name: "ReviewPackageError", problem, message: expect.stringMatching(SENTENCE[problem]) });
  };

  it("opens a good one, zipped again by another program, and keeps only what it knows of the manifest", async () => {
    const read = await readReviewPackage(
      zip([{ name: "app/", mode: 0o040755 }, { ...index, mode: 0o100644 }, manifest({ extra: 1, pages: [{ ...page, onload: "x" }] })]),
    );
    expect(read.manifest).toEqual(good);
    expect(read.files.map((f) => [f.path, f.data.toString()])).toEqual([["app/index.html", index.data]]);
  });

  it("knows the commit it was made from when it says one, and opens without", async () => {
    const head = "0123456789".repeat(4);
    expect((await readReviewPackage(zip([index, manifest({ head })]))).manifest).toEqual({ ...good, head });
    for (const no of ["main", "A".repeat(40), "a".repeat(41), `${head}\n`, [head], null])
      expect((await readReviewPackage(zip([index, manifest({ head: no })]))).manifest).toEqual(good);
  });

  it.each([
    "../evil.html",
    "app/../../evil.html",
    "/etc/evil",
    "//host/evil",
    "C:/evil",
    "app/a:stream",
    "app\\..\\..\\evil",
    "app/.. /evil",
    "app/./a",
    "app//a",
    "app/a\0.html",
    "../",
    "",
  ])("refuses the path %j", async (name) => {
    expect(staysInside(name)).toBe(false);
    await refused(zip([index, manifest(), { name, data: name.endsWith("/") ? "" : "x" }]), "unsafe");
  });

  it("keeps the odd names that real builds have", () => {
    for (const name of ["app/_next/[...slug]/$d.txt", "app/.well-known/a", "app/__next._tree.txt", "app/a..b", "app/über uns.html"])
      expect(staysInside(name)).toBe(true);
  });

  it.each([
    ["a link", 0o120777],
    ["a device", 0o020666],
    ["a folder's mode on a file", 0o040755],
  ])("refuses %s", async (_, mode) => {
    await refused(zip([index, manifest(), { name: "app/a", data: "/etc/passwd", mode }]), "unsafe");
  });

  it.skipIf(process.platform === "win32")("refuses a link that our own zip kept", async () => {
    const data = await zipOf(
      "",
      async (dir) => {
        mkdirSync(path.join(dir, "app"));
        symlinkSync("/etc/passwd", path.join(dir, "app/a"));
      },
      async (file) => (await import("node:fs/promises")).readFile(file),
    );
    await refused(data, "unsafe");
  });

  it("refuses too many files, and more than fits, before unpacking any", async () => {
    await refused(zip([index, manifest(), ...Array.from({ length: REVIEW_PACKAGE_LIMITS.files }, (_, i) => ({ name: `app/${i}` }))]), "large");
    await refused(zip([index, manifest(), { name: "app/a", size: REVIEW_PACKAGE_LIMITS.bytes }]), "large");
    const big = path.join(folder({ "big.zip": "" }), "big.zip");
    truncateSync(big, REVIEW_PACKAGE_LIMITS.bytes * 2);
    await refused(big, "large");
  });

  it("refuses a file that unpacks to more than the list says", async () => {
    await refused(zip([index, manifest(), { name: "app/a", data: Buffer.alloc(5_000_000), size: 10 }]), "broken");
    await refused(zip([index, { ...manifest(), data: Buffer.alloc(2_000_000, " ") }]), "broken");
  });

  it("says so when a newer Inspa made it, whatever else is in it", async () => {
    await refused(zip([{ name: REVIEW_MANIFEST_FILE, data: '{"format":2,"pages":"elsewhere"}' }, { name: "other/file" }]), "newer");
  });

  it.each<[string, Entry[]]>([
    ["no manifest", [index]],
    ["a manifest that isn't JSON", [index, { name: REVIEW_MANIFEST_FILE, data: "{" }]],
    ["a manifest that is null", [index, { name: REVIEW_MANIFEST_FILE, data: "null" }]],
    ["a file beside app/", [index, manifest(), { name: "run.sh" }]],
    ["the same file twice", [index, index, manifest()]],
    ["two names for one file", [{ ...index, localName: "app/other.html" }, manifest()]],
    ["an encrypted file", [{ ...index, flags: 1 }, manifest()]],
    ["another way of packing", [{ ...index, method: 12 }, manifest()]],
    ["a damaged file", [{ ...index, crc: 1 }, manifest()]],
  ])("refuses %s", async (_, entries) => {
    await refused(zip(entries), "broken");
  });

  it.each<[string, object]>([
    ["no format", { format: undefined }],
    ["format 0", { format: 0 }],
    ["an id that is a path", { id: "../../../../../../ab" }],
    ["version 1.5", { version: 1.5 }],
    ["no title", { title: undefined }],
    ["a title that is no text", { title: { a: 1 } }],
    ["no maker", { by: "" }],
    ["a note that is no text", { note: 1 }],
    ["a date that is none", { at: "yesterday" }],
    ["an unknown kind", { kind: "toString" }],
    ["no pages", { pages: [] }],
    ["a page that is null", { pages: [null] }],
    ["a page without a size", { pages: [{ ...page, width: undefined }] }],
    ["a page on another site", { pages: [{ ...page, src: "https://evil.test/" }] }],
    ["a page that is a script", { pages: [{ ...page, src: "javascript:alert(1)" }] }],
    ["a page outside app/", { pages: [{ ...page, src: "app/../review.json" }] }],
    ["a page that isn't there", { pages: [{ ...page, src: "app/gone.html" }] }],
    ["a page with a broken address", { pages: [{ ...page, src: "app/%" }] }],
  ])("refuses a manifest with %s", async (_, over) => {
    await refused(zip([index, manifest(over)]), "broken");
  });

  it("refuses what is no zip, and a zip cut short or damaged anywhere, with a sentence", async () => {
    const whole = zip([index, manifest()]);
    await refused(Buffer.alloc(0), "broken");
    await refused(Buffer.from("<html>not a zip</html>"), "broken");
    for (let n = 0; n < whole.length; n += 7) await refused(whole.subarray(0, n), "broken");
    await refused(Buffer.concat([Buffer.from("x"), whole]), "broken");
    for (let n = 0; n < whole.length; n++) {
      const bad = Buffer.from(whole);
      bad[n]! ^= 0xff;
      const e: unknown = await readReviewPackage(bad).then(
        () => undefined,
        (x: unknown) => x,
      );
      // Some bytes say nothing that matters (a date); any refusal is one of ours.
      if (e) expect(e).toMatchObject({ name: "ReviewPackageError" });
    }
  });

  it("reads one from disk, and says when it isn't there", async () => {
    const dir = folder({});
    writeFileSync(path.join(dir, "a.zip"), zip([index, manifest()]));
    expect((await readReviewPackage(path.join(dir, "a.zip"))).manifest.title).toBe("Calmer checkout");
    await expect(readReviewPackage(path.join(dir, "gone.zip"))).rejects.toThrow("Inspa couldn't open this file. Check that it's still there.");
    await refused(dir, "broken");
  });
});
