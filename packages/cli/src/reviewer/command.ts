/** `inspa review <file>`: look around a design somebody sent as one file. Its project isn't there, and nothing is installed. */
import { existsSync } from "node:fs";
import path from "node:path";
import { readReviewPackage, type ReviewPackage, ReviewPackageError } from "@inspa/core";
import { onExitSignal } from "../attach/cleanup.js";
import { type CliIO, DEFAULT_PORT, findUiDir, openBrowser } from "../index.js";
import { printable } from "../launcher/open-pr.js";
import { type Reviewer, REVIEWER_PAGE, startReviewer } from "./server.js";

export const REVIEW_HELP = `Usage: inspa review <file> [options]

Look around a design that somebody sent you as one file: all its pages at a
glance, one page to click through, and how each looks at other sizes. It opens in
your browser. You don't need the project, and nothing is installed.

The design's pages are code from whoever made it. They run on an address of their
own, where they can't reach Inspa, your files or your other tabs.

Options:
  -p, --port <port>  Port for the page (default ${DEFAULT_PORT}; the next free port if busy)
      --no-open      Don't open the browser, just print the address
  -h, --help         Show this help
`;

export interface ReviewArgs {
  file: string | null;
  port: number;
  open: boolean;
  help: boolean;
}

/** Throws an Error with the reason on bad input. */
export function parseReviewArgs(argv: readonly string[]): ReviewArgs {
  const opts: ReviewArgs = { file: null, port: DEFAULT_PORT, open: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i]!;
    const eq = raw.startsWith("--") ? raw.indexOf("=") : -1;
    const name = eq > 0 ? raw.slice(0, eq) : raw;
    switch (name) {
      case "-h":
      case "--help":
        opts.help = true;
        break;
      case "--no-open":
        opts.open = false;
        break;
      case "-p":
      case "--port": {
        const v = eq > 0 ? raw.slice(eq + 1) : argv[++i];
        if (v === undefined || !/^\d{1,5}$/.test(v) || Number(v) > 65535) throw new Error("--port needs a number from 0 to 65535");
        opts.port = Number(v);
        break;
      }
      default:
        if (name.startsWith("-")) throw new Error(`Unknown option: ${printable(name).slice(0, 80)}`);
        if (opts.file !== null) throw new Error(`Unexpected argument: ${printable(raw).slice(0, 200)}`);
        opts.file = raw;
    }
  }
  return opts;
}

export interface ReviewDeps {
  openBrowser?: (url: string) => void;
  /** Tests stop it here; by default it runs until Ctrl+C. */
  onStart?: (reviewer: Reviewer, stop: () => void) => void;
  uiDir?: string;
}

/** Resolves with the exit code after Ctrl+C, or at once when there is nothing to open. */
export async function runReview(argv: readonly string[], io: CliIO, cwd: string, deps: ReviewDeps = {}): Promise<number> {
  let opts: ReviewArgs;
  try {
    opts = parseReviewArgs(argv);
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${REVIEW_HELP}`);
    return 1;
  }
  if (opts.help) {
    io.out(REVIEW_HELP);
    return 0;
  }
  if (!opts.file) {
    io.err(`inspa review needs the file of a design.\n\n${REVIEW_HELP}`);
    return 1;
  }
  const uiDir = deps.uiDir ?? findUiDir();
  if (!existsSync(path.join(uiDir, REVIEWER_PAGE))) {
    io.err(`inspa: The Inspa UI isn't built (no ${path.join(uiDir, REVIEWER_PAGE)}). Run \`npm run build\` in the Inspa folder first.\n`);
    return 1;
  }
  let design: ReviewPackage;
  try {
    design = await readReviewPackage(path.resolve(cwd, opts.file));
  } catch (e) {
    if (!(e instanceof ReviewPackageError)) throw e;
    io.err(`inspa: ${e.message}\n`);
    return 1;
  }
  let reviewer: Reviewer;
  try {
    reviewer = await startReviewer({ design, uiDir, port: opts.port });
  } catch (e) {
    io.err(`inspa: Could not open the design: ${(e as Error).message}\n`);
    return 1;
  }
  if (opts.port !== 0 && reviewer.port !== opts.port) io.out(`Port ${opts.port} is busy, using ${reviewer.port}.\n`);
  // The title is the sender's: it must not reach the terminal as anything but text.
  io.out(`\n${printable(design.manifest.title)} is open at ${reviewer.url}\nPress Ctrl+C to stop.\n`);
  if (opts.open) (deps.openBrowser ?? openBrowser)(reviewer.url);
  return new Promise((resolve) => {
    const stop = () => {
      off();
      void reviewer.close().then(() => resolve(0));
    };
    const off = onExitSignal(stop);
    deps.onStart?.(reviewer, stop);
  });
}
