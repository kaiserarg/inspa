/**
 * A design's built pages in one file, which show without the project: a zip of what {@link buildSnapshot} makes (the web
 * files under `app/`, with sample data, and no keys) and {@link REVIEW_MANIFEST_FILE}, which says what they are.
 *
 * Writing and reading share their rules, so a package that was written can be read. Reading treats the file as a
 * stranger's: nothing is written to disk or run, and it is refused with a sentence for the person
 * ({@link ReviewPackageError}) rather than read in part. What comes back is still code somebody else wrote: show it on
 * an address of its own, never on one that Inspa itself answers on.
 *
 * The files have to be served at {@link reviewPackagePath}, because Next, React Router and TanStack Start build
 * for one fixed address. Each version has its own, so two of them can be open side by side.
 * Next's links between pages also need its `.txt` files served as `text/plain`.
 */
import { mkdir, open, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { zipOf } from "../export/project.js";
import { staysInside, UnzipError, type UnzipProblem, type ZipEntry, zipEntries } from "../export/unzip.js";
import { ExportError } from "../export/zip.js";
import { builtEnvOptions } from "./build.js";
import { readBuiltEnv, type ScanFinding, scanSnapshot } from "./scan.js";
import { type BuildSnapshotOptions, buildSnapshot, type SnapshotKind, type SnapshotPage } from "./snapshot.js";

/** Goes up when an older Inspa could no longer read a package rightly. */
export const REVIEW_PACKAGE_FORMAT = 1;
export const REVIEW_MANIFEST_FILE = "review.json";
export const REVIEW_PACKAGE_LIMITS = { files: 5_000, bytes: 200_000_000 } as const;

const MAX_MANIFEST = 1_000_000;
/** What a zip adds around its files: names and headers. */
export const MAX_REVIEW_PACKAGE = REVIEW_PACKAGE_LIMITS.bytes + 10_000_000;
const MAX_LINE = 200;
const MAX_NOTE = 10_000;
const MAX_PAGES = 500;
const MAX_SIDE = 100_000;
const KINDS: Record<SnapshotKind, true> = { spa: true, pages: true, next: true, "react-router": true, "tanstack-start": true };

export interface ReviewManifest {
  format: typeof REVIEW_PACKAGE_FORMAT;
  /** The design's: the same in all its versions. */
  id: string;
  /** 1, 2, 3… */
  version: number;
  title: string;
  /** Who made it, as they call themselves. Nothing proves it. */
  by: string;
  /** What they want to say about this version. */
  note?: string;
  /** When it was made, as an ISO date. */
  at: string;
  /**
   * The newest commit of the design's pull request, when that is the code these pages were built from. Only then can a
   * verdict on them be a review of the code. Any other value is left out when it is read, as an Inspa that doesn't know
   * this does.
   */
  head?: string;
  kind: SnapshotKind;
  /** `src` is relative to {@link reviewPackagePath}, and its file is in the package. */
  pages: SnapshotPage[];
}

export interface ReviewPackage {
  manifest: ReviewManifest;
  /** All under `app/`. */
  files: { path: string; data: Buffer }[];
}

/** `broken`: no package, or a damaged one. `newer`: from a newer Inspa. `unsafe`: a path out of the folder, or a link. */
export type ReviewPackageProblem = "broken" | "newer" | "unsafe" | "large";

/** Its message is a sentence for the person. */
export class ReviewPackageError extends Error {
  override name = "ReviewPackageError";
  constructor(
    readonly problem: ReviewPackageProblem,
    message: string,
  ) {
    super(message);
  }
}

const LIMITS_TEXT = `${REVIEW_PACKAGE_LIMITS.files.toLocaleString("en-US")} files and ${REVIEW_PACKAGE_LIMITS.bytes / 1_000_000} MB`;
const broken = () => new ReviewPackageError("broken", "This file isn't a design from Inspa, or it's damaged. Ask for it again.");
const tooLarge = () => new ReviewPackageError("large", `This design is too large to open. Inspa opens designs of up to ${LIMITS_TEXT}.`);
const REFUSALS: Record<UnzipProblem, () => ReviewPackageError> = {
  broken,
  large: tooLarge,
  path: () => new ReviewPackageError("unsafe", "Inspa didn't open this design, because a file in it points outside its own folder."),
  link: () => new ReviewPackageError("unsafe", "Inspa didn't open this design, because it holds a link to another file."),
};

/** Where a package's `app/` folder has to be served, with a slash at both ends. */
export function reviewPackagePath({ id, version }: Pick<ReviewManifest, "id" | "version">): string {
  return `/s/${id}-${version}/`;
}

const isLine = (v: unknown, max = MAX_LINE): v is string => typeof v === "string" && v.trim() !== "" && v.length <= max;
const isSide = (v: unknown): v is number => typeof v === "number" && v > 0 && v <= MAX_SIDE;

/** The file in the package that a page opens; undefined when its address isn't a path under `app/`. */
function fileOf(src: string): string | undefined {
  try {
    const file = decodeURIComponent(src.replace(/[?#].*$/s, ""));
    return file.startsWith("app/") ? file.replace(/\/$/, "/index.html") : undefined;
  } catch {
    return undefined;
  }
}

/** What is wrong with what a person fills in, as a sentence. */
function problemInText(m: Record<string, unknown>): string | undefined {
  if (typeof m.id !== "string" || !/^[a-z2-7]{20}$/.test(m.id)) return "The design's id isn't one that Inspa made.";
  if (!Number.isSafeInteger(m.version) || (m.version as number) < 1) return "A design's version is a whole number from 1.";
  if (!isLine(m.title)) return `Give the design a title of up to ${MAX_LINE} characters.`;
  if (!isLine(m.by)) return `Say who made the design, in up to ${MAX_LINE} characters.`;
  if (m.note !== undefined && (typeof m.note !== "string" || m.note.length > MAX_NOTE))
    return `Keep the note under ${MAX_NOTE.toLocaleString("en-US")} characters.`;
  return undefined;
}

/** The manifest in `value`, with nothing in it that it shouldn't have; undefined when it isn't right for these files. */
function manifestOf(value: unknown, files: ReadonlySet<string>): ReviewManifest | undefined {
  const m = value as Record<string, unknown>;
  if (problemInText(m)) return undefined;
  const { id, version, title, by, note, at, head, kind, pages } = m as unknown as ReviewManifest;
  if (typeof at !== "string" || Number.isNaN(Date.parse(at)) || new Date(at).toISOString() !== at) return undefined;
  if (typeof kind !== "string" || !Object.hasOwn(KINDS, kind)) return undefined;
  if (!Array.isArray(pages) || !pages.length || pages.length > MAX_PAGES) return undefined;
  const fine = pages.every((p: unknown) => {
    const { name, src, width, height } = (p ?? {}) as Partial<SnapshotPage>;
    return isLine(name) && typeof src === "string" && files.has(fileOf(src) ?? "") && isSide(width) && isSide(height);
  });
  if (!fine) return undefined;
  return {
    format: REVIEW_PACKAGE_FORMAT,
    id,
    version,
    title,
    by,
    ...(note === undefined ? {} : { note }),
    at,
    ...(typeof head === "string" && /^[0-9a-f]{40}$/.test(head) ? { head } : {}),
    kind,
    pages: pages.map(({ name, src, width, height }) => ({ name, src, width, height })),
  };
}

export interface WriteReviewPackageOptions extends Omit<BuildSnapshotOptions, "siteUrl" | "id"> {
  /** From `newSnapshotId()` for a design's first version; the caller keeps it and passes the same one for the next. */
  id: string;
  version: number;
  title: string;
  by: string;
  note?: string;
  /** Default: now. */
  at?: Date;
  /** See {@link ReviewManifest.head}. Asked when the pages are built. */
  head?: () => Promise<string | undefined>;
}

export type WriteReviewPackageResult =
  | {
      ok: true;
      /** The zip. */
      data: Buffer;
      manifest: ReviewManifest;
      /** Names of the frames the build has no page for. */
      leftOut: string[];
    }
  | { ok: false; reason: "scan"; findings: ScanFinding[]; message: string };

/** What the person wrote, searched for keys as the build is. */
function keysInText(opts: WriteReviewPackageOptions, env: ReadonlyMap<string, string | readonly string[]>): ScanFinding[] {
  // An app's name often sits in a setting too (`VITE_APP_NAME`), and is no key: here only values with a digit count.
  const keys = new Map([...env].map(([name, v]) => [name, [v].flat().filter((value) => /^\S*\d\S*$/.test(value))] as const));
  const frames = opts.frames.flatMap((f) => [f.name, f.route, f.search ?? ""]);
  return scanSnapshot([{ path: REVIEW_MANIFEST_FILE, data: [opts.title, opts.by, opts.note ?? "", ...frames].join("\n") }], keys);
}

/**
 * Builds the design at `opts.root` and packs it. A key in the build or in the texts is a result, as it is for
 * {@link buildSnapshot}; everything else that stops it throws an error whose message is for the person.
 */
export async function writeReviewPackage(opts: WriteReviewPackageOptions): Promise<WriteReviewPackageResult> {
  const { id, version, title, by, note, at = new Date(), head, ...build } = opts;
  const problem = problemInText({ id, version, title, by, note });
  if (problem) throw new ExportError(problem);
  if (opts.frames.length > MAX_PAGES) throw new ExportError(`Pick up to ${MAX_PAGES} pages.`);
  const unnamed = opts.frames.find((f) => !isLine(f.name));
  if (unnamed) throw new ExportError(`Give the page at ${unnamed.route} a name of up to ${MAX_LINE} characters.`);

  const env = opts.env ?? readBuiltEnv(opts.root, process.env, await builtEnvOptions(opts.root));
  const findings = keysInText(opts, env);
  if (findings.length) {
    const what = [...new Set(findings.map((f) => `${f.what} (${f.masked})`))].join(", ");
    return {
      ok: false,
      reason: "scan",
      findings,
      message: `Not packed: the title, the note or a name holds what looks like a key or a private setting: ${what}. Take it out, then try again.`,
    };
  }

  // The host is never asked: only the path of the address ends up in a build.
  const made = await buildSnapshot({ ...build, env, siteUrl: "https://package.invalid/", id: `${id}-${version}` });
  if (!made.ok) return made;

  const files = made.files.map((f) => ({ path: f.path, data: typeof f.data === "string" ? Buffer.from(f.data) : f.data }));
  const outside = files.find((f) => !staysInside(f.path));
  if (outside) throw new ExportError(`A file's name doesn't work on every computer: ${outside.path.slice("app/".length)}. Rename it, then try again.`);
  const value = { id, version, title, by, note, at: at.toISOString(), head: await head?.(), kind: made.kind, pages: made.pages };
  const manifest = manifestOf(value, new Set(files.map((f) => f.path)));
  if (!manifest) throw new ExportError("A page's size or address doesn't work in a package.");
  files.push({ path: REVIEW_MANIFEST_FILE, data: Buffer.from(JSON.stringify(manifest, null, 2)) });
  if (files.length > REVIEW_PACKAGE_LIMITS.files || files.reduce((n, f) => n + f.data.length, 0) > REVIEW_PACKAGE_LIMITS.bytes)
    throw new ExportError(`This design is too large for one file. It can have up to ${LIMITS_TEXT}.`);
  if (files.at(-1)!.data.length > MAX_MANIFEST) throw new ExportError("These pages' names and addresses are too long for one file. Pick fewer pages.");

  const data = await zipOf(
    "",
    async (dir) => {
      for (const f of files) {
        const to = path.join(dir, f.path);
        await mkdir(path.dirname(to), { recursive: true });
        await writeFile(to, f.data);
      }
    },
    (file) => readFile(file),
  );
  return { ok: true, data, manifest, leftOut: made.leftOut };
}

/** The file at `file`; one that is too large is refused before it is read. */
async function bytesOf(file: string): Promise<Buffer> {
  const handle = await open(file, "r").catch(() => {
    throw new ReviewPackageError("broken", "Inspa couldn't open this file. Check that it's still there.");
  });
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw broken();
    if (info.size > MAX_REVIEW_PACKAGE) throw tooLarge();
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

async function manifestValue(entry: ZipEntry | undefined): Promise<Record<string, unknown>> {
  if (!entry || entry.size > MAX_MANIFEST) throw broken();
  const text = (await entry.read()).toString("utf8");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw broken();
  }
  if (typeof value !== "object" || value === null) throw broken();
  return value as Record<string, unknown>;
}

/** Reads a package from its path or its bytes. Throws {@link ReviewPackageError} for anything that isn't a whole, safe one. */
export async function readReviewPackage(from: string | Uint8Array): Promise<ReviewPackage> {
  const zip = typeof from === "string" ? await bytesOf(from) : Buffer.from(from.buffer, from.byteOffset, from.byteLength);
  if (zip.length > MAX_REVIEW_PACKAGE) throw tooLarge();
  return readReviewEntries(() => zipEntries(zip, REVIEW_PACKAGE_LIMITS));
}

/** The package in the zip GitHub makes of a commit, which has everything in one folder named after the commit. */
export async function readReviewArchive(zip: Buffer): Promise<ReviewPackage> {
  if (zip.length > MAX_REVIEW_PACKAGE) throw tooLarge();
  return readReviewEntries(() => {
    // Its folders are entries too, and don't count as files.
    const entries = zipEntries(zip, { ...REVIEW_PACKAGE_LIMITS, files: Number.POSITIVE_INFINITY });
    if (entries.length > REVIEW_PACKAGE_LIMITS.files) throw new UnzipError("large");
    const top = `${entries[0]?.path.split("/")[0]}/`;
    if (!entries.every((e) => e.path.startsWith(top))) throw new UnzipError("broken");
    return entries.map((e) => ({ ...e, path: e.path.slice(top.length) }));
  });
}

/**
 * The package in a list of files, wherever they are kept. `list` has held the names and sizes to the rules of
 * `zipEntries`, and throws an `UnzipError` as it does. Throws {@link ReviewPackageError}.
 */
export async function readReviewEntries(list: () => ZipEntry[]): Promise<ReviewPackage> {
  try {
    const entries = list();
    const value = await manifestValue(entries.find((e) => e.path === REVIEW_MANIFEST_FILE));
    // First: a newer Inspa may have changed everything else.
    if (!Number.isSafeInteger(value.format) || (value.format as number) < 1) throw broken();
    if ((value.format as number) > REVIEW_PACKAGE_FORMAT)
      throw new ReviewPackageError("newer", "This design was made with a newer version of Inspa. Update Inspa, then open it again.");
    const app = entries.filter((e) => e.path !== REVIEW_MANIFEST_FILE);
    if (!app.every((e) => e.path.startsWith("app/"))) throw broken();
    const manifest = manifestOf(value, new Set(app.map((e) => e.path)));
    if (!manifest) throw broken();
    const files: ReviewPackage["files"] = [];
    for (const e of app) files.push({ path: e.path, data: await e.read() });
    return { manifest, files };
  } catch (e) {
    throw e instanceof UnzipError ? REFUSALS[e.problem]() : e;
  }
}
