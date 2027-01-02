// Types for e2e/perf-others.mjs, so the perf specs type-check.
export interface Proc {
  ppid: number;
  self: number;
  children: number;
  start: string;
  own?: boolean;
}
export interface Snapshot {
  /** performance.now() when it was taken. */
  at: number;
  root: number;
  rootParent: number;
  cpu: { total: number; steal: number };
  procs: Map<number, Proc>;
}
export const OWN_MARK: string;
export function parseStat(text: string): Proc;
export function parseCpu(text: string): { total: number; steal: number };
export function snapshot(root?: number): Snapshot | null;
export function othersShare(before: Snapshot, after: Snapshot): number;
