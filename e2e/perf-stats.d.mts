// Types for e2e/perf-stats.mjs (#794, #1601), so the perf specs type-check.
export function p95(values: number[]): number;
export function median(values: number[]): number;
export function allowedMs(budget: number, slack?: number, tolerance?: number): number;
export function roundsVerdict(values: number[], limit: number, rounds: number): "ok" | "over" | "again";
/** A reading of the machine, taken outside the product. */
export interface Reading {
  /** 1-minute load average over the number of cores. */
  loadPerCore: number;
  /** Share of the machine's CPU (0 to 1) other programs took since an earlier reading; null where it can't be read. */
  othersShare?: number | null;
  /** The fixed CPU benchmark in a Node worker, ms (median of its runs). */
  benchMs: number;
}
export interface FitnessLimits {
  maxLoadPerCore: number;
  maxOthersShare: number;
  maxBenchRatio: number;
  reference: { benchMs: number };
}
export interface Fitness {
  fit: boolean;
  why: string[];
}
export function settledBench(run: () => Promise<number>, slow: (ms: number) => boolean, tries: number, pause: () => Promise<void>): Promise<number>;
export function benchSlow(benchMs: number, limits: FitnessLimits): boolean;
export function fitness(reading: Reading, limits: FitnessLimits): Fitness;
export function finalVerdict(verdict: "ok" | "over", readings: Fitness[]): "ok" | "over" | "unmeasured";
export const NOT_MEASURED: string;
