// Percentiles for the speed budgets (#742, #794), shared by e2e/perf.spec.ts and its unit test.

/**
 * The p95 of `values` by the nearest-rank method: the ceil(0.95 × n)-th smallest, rounded to 0.1 ms.
 * With 40 samples that is the 38th: the two slowest runs are allowed to be outliers (a busy machine,
 * a GC). Taking index floor(0.95 × n) instead read 20 samples' p95 as their maximum (#794).
 * 0 for no values.
 */
export function p95(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const v = sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)];
  return Math.round(v * 10) / 10;
}

/** The median of `values` (the middle one of an odd count, the upper middle of an even one), 0 for none. */
export function median(values) {
  if (!values.length) return 0;
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

/**
 * The most a metric may read before it fails (#4): the budget as written, plus its vsync `slack`, plus
 * `tolerance` of that (0.2 = 20%) for the noise of a shared, GitHub-hosted CI runner. Rounded to 0.1 ms.
 * The budget itself is never changed: the table shows it as written, and this is only the line a CI run
 * fails at.
 */
export function allowedMs(budget, slack = 0, tolerance = 0) {
  return Math.round((budget + slack) * (1 + tolerance) * 10) / 10;
}

/**
 * The verdict on a metric from the rounds measured so far (#1601), of `rounds` in all (an odd number).
 * Each value is one round's statistic (a p95, or a median). The metric is judged by the MEDIAN of its
 * rounds against `limit`, the budget exactly as written: nothing here scales it.
 *   ok     the median is at or under the limit
 *   over   the median is over the limit
 *   again  the median is not decided yet: measure another round
 * The median of 3 rounds is decided as soon as 2 of them are on the same side of the limit, so the third
 * round is only measured when the first two disagree; the verdict is the same as measuring all three.
 * A slow machine can only push a round over, so one noisy round no longer fails a metric, and a metric
 * that is really over is over in most rounds and fails.
 */
export function roundsVerdict(values, limit, rounds) {
  const need = Math.floor(rounds / 2) + 1;
  const within = values.filter((v) => v <= limit).length;
  if (within >= need) return "ok";
  if (values.length - within >= need) return "over";
  return "again";
}

/**
 * Whether the machine is fit to measure on (#1601), from a reading taken OUTSIDE the product: the
 * share of the CPU other programs took (`othersShare`, e2e/perf-others.mjs), and how long a fixed pure-CPU
 * benchmark took in a Node worker. Busy when other programs took more than `maxOthersShare`, or the
 * benchmark ran more than `maxBenchRatio` times slower than the `benchMs` recorded on a quiet machine.
 * Where the share can't be read (not Linux, `othersShare` null), the 1-minute load average per core stands
 * in, against `maxLoadPerCore`. Only there: it counts the product's own work too, so a slower product would
 * read as a busy machine and be skipped. Returns { fit, why }: `why` names each reason in words.
 */
export function fitness(reading, limits) {
  const why = [];
  if (reading.othersShare != null) {
    if (reading.othersShare > limits.maxOthersShare)
      why.push(`other programs took ${Math.round(reading.othersShare * 100)}% of the CPU (limit ${Math.round(limits.maxOthersShare * 100)}%)`);
  } else if (reading.loadPerCore > limits.maxLoadPerCore) why.push(`load ${reading.loadPerCore.toFixed(2)} per core (limit ${limits.maxLoadPerCore})`);
  if (benchSlow(reading.benchMs, limits))
    why.push(`CPU benchmark ×${(reading.benchMs / limits.reference.benchMs).toFixed(2)} of the quiet reference (limit ×${limits.maxBenchRatio})`);
  return { fit: why.length === 0, why };
}

/**
 * The benchmark's time on this machine, from `run` (one benchmark, ms). When it reads `slow`, it runs again after
 * `pause`, up to `tries` in all, until one doesn't, and the fastest counts. The page under test often still works for
 * a moment after a round, and that slows the benchmark on a machine that runs nothing else: read once, the product's
 * own work excused a slowdown as a busy machine. A machine that is slow or shared stays slow through all of them.
 */
export async function settledBench(run, slow, tries, pause) {
  let best = await run();
  for (let i = 1; i < tries && slow(best); i++) {
    await pause();
    best = Math.min(best, await run());
  }
  return best;
}

/** Whether the benchmark says the machine is slower than the quiet reference allows. */
export const benchSlow = (benchMs, limits) => benchMs / limits.reference.benchMs > limits.maxBenchRatio;

/**
 * What a metric's rounds and the machine readings around them add up to (#1601):
 *   ok          within budget. A busy machine only makes things slower, so this needs no fit machine.
 *   over        over budget on a machine that was fit before, between and after the rounds
 *   unmeasured  over budget, and at least one reading says the machine was busy: the number says
 *               nothing about the product. Never a pass.
 */
export function finalVerdict(verdict, readings) {
  if (verdict === "ok") return "ok";
  return readings.every((r) => r.fit) ? "over" : "unmeasured";
}

/** The line a run prints, once, when a speed budget could not be checked. The CI runner looks for it. */
export const NOT_MEASURED = "perf not measured: machine busy";
