/**
 * The pull request a project was opened from (launcher/pull-request.ts writes it in the git config of the branch it
 * checks out), and where changes made on it can go: onto its own branch, or into a new pull request. That one goes into
 * the first one's branch, so it holds only the new changes; a fork's branch is in another repository, so there it goes
 * into the branch the first one goes into, with the first one's commits under it. Only reads, and only on this computer.
 */
import * as core from "@inspa/core";

export interface OpenedFrom {
  /** Its page; undefined for a branch opened without a pull request. */
  url?: string;
  number?: number;
  /** Its branch takes the changes: in this repository, or in a fork whose owner lets this project's people push. */
  existingPr?: core.ExistingPr;
  /** Its branch is in another repository. */
  fork: boolean;
  /** The branch it goes into. */
  baseBranch?: string;
  /** The branch a new pull request goes into. */
  into?: string;
  /** The commits GitHub has of it already, as a ref here. */
  head?: string;
}

/** What `branch`, a local branch, was opened from; null for one Inspa didn't check out for a pull request. */
export async function openedFrom(root: string, branch: string, run: core.CommandRunner = core.defaultRunner): Promise<OpenedFrom | null> {
  const get = async (key: string) => {
    const r = await run("git", ["config", "--get", `branch.${branch}.${key}`], { cwd: root });
    return r.code === 0 ? r.stdout.trim() || undefined : undefined;
  };
  const pushTo = await get("inspaPushTo");
  if (!pushTo) return null;
  const [url, named, baseBranch] = await Promise.all([get("inspaPullRequest"), get("inspaPushBranch"), get("inspaBaseBranch")]);
  const its = named && !named.startsWith("-") ? named : undefined;
  const number = Number(/\/pull\/(\d+)$/.exec(url ?? "")?.[1] ?? 0) || undefined;
  const here = pushTo === "origin" && !!its;
  const pushable = here || /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\.git$/.test(pushTo);
  const into = here ? its : baseBranch;
  const head = here ? `refs/remotes/origin/${its}` : number ? `refs/inspa/pull/${number}` : undefined;
  return {
    fork: !here,
    ...(url ? { url } : {}),
    ...(number ? { number } : {}),
    ...(url && pushable && its ? { existingPr: { url, pushTo, branch: its } } : {}),
    ...(baseBranch ? { baseBranch } : {}),
    ...(into ? { into } : {}),
    ...(head ? { head } : {}),
  };
}
