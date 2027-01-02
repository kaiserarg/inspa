/**
 * Sending only some pages of a design: which pages it changes, what each one needs, and what leaves the rest out.
 *
 *   const plan = await pagePlan(session);                       // the pages, and which can't be split
 *   const split = await splitPages(session, plan, ["/settings"]); // send all but Settings
 *   // split.drop: steps to take out · split.held: files to put back · split.keep: files as the design has them
 *
 * A page needs the changed files its own file reaches by imports. A shared file goes with any page that is sent and
 * needs it, whole. A step made only on pages that are left out is taken out (so its lines in files no page reaches,
 * such as the list of routes or a stylesheet, stay out too). Pages whose steps can't be taken out alone, because
 * another step builds on the same lines, go together.
 *
 * Reads only.
 */
import { draftImportResolver } from "../draft-imports.js";
import { DESIGN_DIR } from "../design-workspace.js";
import { importedFile } from "../library.js";
import { discoverRoutes, type RouteDiscovery } from "../routes.js";
import { routeMatches } from "../screen-scope.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts = require("typescript");
import { repoPaths } from "../edit/git.js";
import { defaultRunner } from "../handoff.js";
import { appTree, designContents, withEntries, type DesignContents } from "./contents.js";
import { pageFile, plainRoute, readPrototypePages } from "./prototype-pages.js";
import { changedFiles, checkpointTree, SessionConflictError, withoutSteps, type Session, type SessionHandoffRecord } from "./session.js";

/** One page the design changes. */
export interface DesignPage {
  route: string;
  /** Pages this one can't be sent without: they changed the same lines. */
  with: string[];
  /** Another change builds on this page's lines, so it can't stay out. */
  fixed: boolean;
  /** Pages that share a changed file with this one, listed or not. */
  also: string[];
}

export interface PagePlan {
  pages: DesignPage[];
  /** The steps (their numbers in the session) and the pages each was made on; none: it goes whatever is ticked. */
  steps: Array<{ n: number; pages: string[]; files: string[] }>;
  /** The changed files each listed page needs. */
  needs: Map<string, Set<string>>;
  /** The design as it is, without `exclude`. */
  contents: DesignContents;
}

export interface PageSplit {
  /** Pages left out, as the list names them. */
  left: string[];
  /** Steps to take out. */
  drop: number[];
  /** Changed files that only the pages left out need: put back to what the design started from. */
  held: Set<string>;
  /** Changed files a page that is sent needs: as the design has them, whatever the steps taken out did. */
  keep: Set<string>;
}

const CODE = /\.[cm]?[jt]sx?$/;

/** What each file of the app imports of the app's own files. */
function imports(root: string): (file: string) => string[] {
  const top = path.resolve(root);
  const resolve = draftImportResolver(top);
  const known = new Map<string, string[]>();
  return (file) => {
    let to = known.get(file);
    if (to) return to;
    to = [];
    if (CODE.test(file)) {
      try {
        for (const f of ts.preProcessFile(readFileSync(path.join(top, file), "utf8"), true, true).importedFiles) {
          const at = importedFile(top, resolve, f.fileName, file);
          if (at && at !== file) to.push(at);
        }
      } catch {
        // a file that is gone imports nothing
      }
    }
    known.set(file, to);
    return to;
  };
}

/** Every file `from` reaches by imports, itself included. */
function reach(from: string, of: (file: string) => string[]): Set<string> {
  const all = new Set([from]);
  for (const file of all) for (const to of of(file)) all.add(to);
  return all;
}

/** The route the app's own list has for `at` (`/invoices/42` is `/invoices/:id`). */
function listed(found: RouteDiscovery, at: string): string {
  const own = found.routes.filter((r) => r.source !== "link");
  return (own.find((r) => r.path === at) ?? own.find((r) => routeMatches(r.path, at)))?.path ?? at;
}

const routesOf = (found: RouteDiscovery) => [...new Set(found.routes.map((r) => r.path))];

const cache = new Map<string, PagePlan>();

/** The pages the design changes. `exclude`: steps left out anyway (unticked in History). */
export async function pagePlan(session: Session, exclude: readonly number[] = []): Promise<PagePlan> {
  const root = session.root;
  const key = `${path.resolve(root)}\0${session.checkpoints[session.cur]!.sha}\0${session.cur}\0${exclude.join(",")}\0${readPrototypePages(root).join(",")}`;
  const known = cache.get(key);
  if (known) return known;

  const out = new Set(exclude);
  const numbers = Array.from({ length: session.cur }, (_, i) => i + 1).filter((n) => !out.has(n));
  const copy = out.size ? await withoutSteps(session, [...out]) : session;
  const contents = await designContents(copy);
  const changed = new Set(contents.files.map((f) => f.file).filter((f) => !f.startsWith(`${DESIGN_DIR}/`)));
  const marks = new Set(readPrototypePages(root));
  const found = discoverRoutes(root);
  const of = imports(root);
  const files = new Map<string, string | undefined>();
  const fileOf = (route: string) => {
    if (!files.has(route)) files.set(route, pageFile(root, found, route));
    return files.get(route);
  };

  const steps: PagePlan["steps"] = [];
  for (const i of contents.steps) {
    const cp = copy.checkpoints[i]!;
    const mine = (await changedFiles(copy, i - 1, i)).filter((f) => changed.has(f));
    // The pages whose own files it changed; else the page it was made on.
    let pages = routesOf(found).filter((r) => mine.includes(fileOf(r) ?? ""));
    if (!pages.length && cp.route) pages = [listed(found, plainRoute(cp.route))];
    steps.push({ n: numbers[i - 1]!, pages: pages.filter((p) => !marks.has(p)), files: mine });
  }

  const routes = [...new Set(steps.flatMap((s) => s.pages))];
  const everything = [...new Set([...routesOf(found), ...routes])];
  const reached = new Map<string, Set<string>>();
  for (const route of everything) {
    const file = fileOf(route);
    reached.set(route, new Set(file ? [...reach(file, of)].filter((f) => changed.has(f)) : []));
  }
  const needs = new Map(routes.map((r) => [r, reached.get(r)!]));

  const pages: DesignPage[] = [];
  for (const route of routes) {
    const group = new Set([route]);
    let fixed = false;
    for (;;) {
      const drop = steps.filter((s) => s.pages.length && s.pages.every((p) => group.has(p))).map((s) => s.n);
      if (!drop.length) break;
      try {
        await withoutSteps(session, [...out, ...drop]);
        break;
      } catch (e) {
        if (!(e instanceof SessionConflictError)) throw e;
        const more = steps.flatMap((s) => (!drop.includes(s.n) && s.files.some((f) => e.files.includes(f)) ? s.pages : [])).filter((p) => !group.has(p));
        if (!more.length) {
          fixed = true;
          break;
        }
        for (const p of more) group.add(p);
      }
    }
    group.delete(route);
    const mine = needs.get(route)!;
    const also = everything.filter((other) => other !== route && !marks.has(other) && [...reached.get(other)!].some((f) => mine.has(f)));
    pages.push({ route, with: [...group], fixed, also });
  }
  const plan = { pages, steps, needs, contents };
  if (cache.size > 20) cache.clear();
  cache.set(key, plan);
  return plan;
}

/** `leave` with the pages that go with them, without the ones that can't stay out or that the design doesn't list. */
export function leftPages(plan: Pick<PagePlan, "pages">, leave: readonly string[]): string[] {
  const by = new Map(plan.pages.map((p) => [p.route, p]));
  const left = new Set(leave.filter((r) => by.has(r)));
  for (const r of left) for (const other of by.get(r)!.with) left.add(other);
  for (const r of left) if (by.get(r)!.fixed || by.get(r)!.with.some((o) => by.get(o)?.fixed)) left.delete(r);
  return plan.pages.map((p) => p.route).filter((r) => left.has(r));
}

/** What leaving the pages `leave` out takes. */
export function splitPages(plan: PagePlan, leave: readonly string[]): PageSplit {
  const left = leftPages(plan, leave);
  const gone = new Set(left);
  const drop = plan.steps.filter((s) => s.pages.length && s.pages.every((p) => gone.has(p))).map((s) => s.n);
  const keep = new Set<string>();
  for (const [route, files] of plan.needs) if (!gone.has(route)) for (const f of files) keep.add(f);
  const held = new Set<string>();
  for (const route of left) for (const f of plan.needs.get(route)!) if (!keep.has(f)) held.add(f);
  // A step that goes whatever is ticked keeps its files.
  for (const s of plan.steps) if (!s.pages.length) for (const f of s.files) held.delete(f);
  return { left, drop, held, keep };
}

/**
 * The pages a send leaves out. A push onto a branch that left some out leaves the same ones out, unless told.
 * `rest`: a new pull request for what no earlier one has; `others` are the pages the earlier ones have.
 */
export function choosePages(
  plan: Pick<PagePlan, "pages">,
  record: Pick<SessionHandoffRecord, "left" | "others"> | undefined,
  ask: { leave?: readonly string[]; rest?: boolean },
): { leave: string[]; others: string[] } {
  if (!ask.rest) return { leave: [...(ask.leave ?? record?.left ?? [])], others: [...(record?.others ?? [])] };
  const waiting = new Set(record?.left ?? []);
  const others = [...new Set([...(record?.others ?? []), ...plan.pages.map((p) => p.route).filter((r) => !waiting.has(r))])];
  const out = new Set([...(ask.leave ?? []), ...others]);
  // A page an earlier one has goes again when it can't be split from one that is sent now.
  const again = (route: string) => plan.pages.find((p) => p.route === route)?.with.some((w) => !out.has(w));
  return { leave: [...new Set([...(ask.leave ?? []), ...others.filter((r) => !again(r))])], others };
}

/** `tree` with the files in `keep` as the design has them (`design`, a tree). */
export async function keepFiles(root: string, tree: string, design: string, keep: ReadonlySet<string>): Promise<string> {
  if (!keep.size) return tree;
  const { top, prefix } = await repoPaths(root);
  const paths = [...keep].map((f) => prefix + f);
  const r = await defaultRunner("git", ["ls-tree", "-r", "-z", "--full-tree", design, "--", ...paths], { cwd: top });
  if (r.code !== 0) throw new Error(`git ls-tree failed: ${r.stderr.trim()}`);
  const has = new Map(
    r.stdout.split("\0").flatMap((line) => {
      const m = /^(\d+) blob ([0-9a-f]+)\t([\s\S]+)$/.exec(line);
      return m ? [[m[3]!, { mode: m[1]!, sha: m[2]! }] as const] : [];
    }),
  );
  return withEntries(
    top,
    tree,
    paths.map((p) => ({ path: p, ...(has.get(p) ?? { mode: "000000", sha: "0".repeat(40) }) })),
  );
}

/** What the sheet shows of a send: the pages, and how much is going with `leave` left out. */
export interface PagesPreview {
  pages: Array<DesignPage & { sent: boolean }>;
  /** What stays out. */
  left: string[];
  /** Pages no pull request of this design has, after one that left some out. */
  waiting: string[];
  /** The steps whose changes go. */
  steps: number[];
  files: number;
  lines: number;
}

export async function previewPages(session: Session, ask: { leave?: readonly string[]; rest?: boolean; exclude?: readonly number[] }): Promise<PagesPreview> {
  const exclude = [...(ask.exclude ?? [])];
  const plan = await pagePlan(session, exclude);
  const record = session.handoff;
  const { leave, others } = choosePages(plan, record, ask);
  const split = splitPages(plan, leave);
  const { base, notOurs, held } = plan.contents;
  let tree = plan.contents.tree;
  if (split.left.length) {
    const drop = [...exclude, ...split.drop];
    const copy = drop.length ? await withoutSteps(session, drop) : session;
    const kept = await keepFiles(session.root, await checkpointTree(copy, copy.cur), plan.contents.tree, split.keep);
    tree = (await appTree(session.root, base, kept, notOurs, new Set([...held, ...split.held]))).tree;
  }
  const r = await defaultRunner("git", ["diff", "--numstat", "--no-renames", base, tree], { cwd: session.root });
  const changes = r.stdout.split("\n").filter(Boolean);
  const routes = new Set(plan.pages.map((p) => p.route));
  return {
    pages: plan.pages.map((p) => ({ ...p, sent: others.includes(p.route) })),
    left: split.left,
    waiting: (record?.left ?? []).filter((r2) => routes.has(r2) && !record?.others?.includes(r2)),
    steps: plan.steps.map((s) => s.n).filter((n) => !split.drop.includes(n)),
    files: changes.length,
    lines: changes.reduce((n, l) => n + Math.max(...l.split("\t", 2).map((x) => Number(x) || 0)), 0),
  };
}
