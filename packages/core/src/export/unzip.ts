/**
 * Reads a zip a stranger may have written, with `node:zlib` alone. Nothing is written to disk. The list of files is
 * checked before anything is unpacked: names that could leave a folder, links, and more than the limits are refused,
 * and no file unpacks to more than the list says. Zip64, encrypted and split zips are refused too.
 */
import { promisify } from "node:util";
import { crc32, inflateRaw } from "node:zlib";

const inflate = promisify(inflateRaw);
const LOCAL = 0x04034b50;
const ENTRY = 0x02014b50;
const END = 0x06054b50;
const END_SIZE = 22;
const FILE = 0o100000;
const FOLDER = 0o040000;

/** `broken`: not a whole zip. `path`: a name that could leave the folder. `link`: no plain file. `large`: over a limit. */
export type UnzipProblem = "broken" | "path" | "link" | "large";

export class UnzipError extends Error {
  override name = "UnzipError";
  constructor(readonly problem: UnzipProblem) {
    super(`Can't read this zip: ${problem}`);
  }
}

export interface UnzipLimits {
  files: number;
  /** All files together, unpacked. */
  bytes: number;
}

export interface ZipEntry {
  path: string;
  /** Unpacked, as the zip says; {@link read} holds it to that. */
  size: number;
  read(): Promise<Buffer>;
}

/**
 * True when `name` stays inside the folder it is unpacked to, on every system: no root, drive or `\`, and no part that
 * is empty or ends in a dot or a space (`..`, and what Windows turns into it: `.. `).
 */
export function staysInside(name: string): boolean {
  return !/[:\\\p{Cc}]/u.test(name) && name.split("/").every((part) => part !== "" && !/[. ]$/.test(part));
}

function check(ok: boolean, problem: UnzipProblem = "broken"): asserts ok {
  if (!ok) throw new UnzipError(problem);
}

/** Where the list of files is. The end record has to be the last thing in the zip, but for its own comment. */
function endOf(zip: Buffer): number {
  for (let at = zip.length - END_SIZE; at >= 0 && at >= zip.length - END_SIZE - 0xffff; at--) {
    if (zip.readUInt32LE(at) === END && at + END_SIZE + zip.readUInt16LE(at + 20) === zip.length) return at;
  }
  throw new UnzipError("broken");
}

/** The name of an entry; a zip that isn't UTF-8 is not one of ours. */
function nameOf(bytes: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new UnzipError("broken");
  }
}

/** The files in `zip`, checked and not unpacked yet. Folders are left out. Throws {@link UnzipError}. */
export function zipEntries(zip: Buffer, limits: UnzipLimits): ZipEntry[] {
  const end = endOf(zip);
  const count = zip.readUInt16LE(end + 10);
  const start = zip.readUInt32LE(end + 16);
  // One disk, and the list ends where the end record begins.
  check(zip.readUInt32LE(end + 4) === 0 && zip.readUInt16LE(end + 8) === count && start + zip.readUInt32LE(end + 12) === end);
  check(count <= limits.files, "large");

  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  let total = 0;
  let at = start;
  for (let n = 0; n < count; n++) {
    check(at + 46 <= end && zip.readUInt32LE(at) === ENTRY);
    const flags = zip.readUInt16LE(at + 8);
    const method = zip.readUInt16LE(at + 10);
    const sum = zip.readUInt32LE(at + 16);
    const packed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const next = at + 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    check(next <= end);
    const rawName = zip.subarray(at + 46, at + 46 + nameLength);
    const name = nameOf(rawName);
    const type = (zip.readUInt32LE(at + 38) >>> 16) & 0o170000;
    const local = zip.readUInt32LE(at + 42);
    at = next;

    const folder = name.endsWith("/");
    check(staysInside(folder ? name.slice(0, -1) : name), "path");
    check(type === 0 || type === (folder ? FOLDER : FILE), "link");
    check(!names.has(name) && !(flags & 1) && (method === 0 || method === 8));
    names.add(name);
    total += size;
    check(total <= limits.bytes, "large");

    // The header in front of the file has to name the same file, or two programs would see two different zips.
    check(local + 30 <= start && zip.readUInt32LE(local) === LOCAL && zip.readUInt16LE(local + 26) === nameLength);
    const from = local + 30 + nameLength + zip.readUInt16LE(local + 28);
    check(from + packed <= start && zip.subarray(local + 30, local + 30 + nameLength).equals(rawName));
    if (folder) {
      check(size === 0);
      continue;
    }
    entries.push({
      path: name,
      size,
      async read() {
        const body = zip.subarray(from, from + packed);
        // A copy, so that a file doesn't keep the whole zip in memory.
        const data = method === 0 ? Buffer.from(body) : await inflate(body, { maxOutputLength: Math.max(size, 1) }).catch(() => undefined);
        check(data?.length === size && crc32(data) === sum);
        return data;
      },
    });
  }
  check(at === end);
  return entries;
}
