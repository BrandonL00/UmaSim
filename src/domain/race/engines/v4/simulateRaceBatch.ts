import type { Skill } from "../../../skills/types";
import { simulateRace } from "./simulateRace";
import type { RaceTuningOverrides } from "./tuning";
import type { RaceCatalog, RaceResult, RaceSetup } from "./types";

export type BatchCatalog = RaceCatalog & { skills: Skill[] };

export type BatchSkillSummary = {
  skillId: string;
  skillName: string;
  activationCount: number;
  activationRate: number;
  modeled: boolean;
};

export type BatchDistributionBin = {
  start: number;
  end: number;
  count: number;
  rate: number;
};

export type BatchRunReference = {
  runIndex: number;
  seed: string;
  place: number;
  finishTime: number;
};

export type BatchRunnerOutliers = {
  fastestWin: BatchRunReference | null;
  slowestWin: BatchRunReference | null;
  worstFinish: BatchRunReference;
  representative: BatchRunReference;
};

export type BatchRunnerSummary = {
  runnerId: string;
  runnerName: string;
  wins: number;
  winRate: number;
  topThreeRate: number;
  averagePlace: number;
  averageFinishTime: number;
  finishTimeP90: number;
  averageRemainingStamina: number;
  placeDistribution: number[];
  finishTimeDistribution: BatchDistributionBin[];
  outliers: BatchRunnerOutliers;
  skills: BatchSkillSummary[];
};

export type RaceBatchResult = {
  baseSeed: string;
  setup: RaceSetup;
  runCount: number;
  runs: BatchRunSummary[];
  runners: BatchRunnerSummary[];
};

/** Versioned, portable record for saving a completed batch outside the browser. */
export type RaceBatchLogDocument = {
  version: 1;
  kind: "race-batch";
  exportedAt: string;
  batch: RaceBatchResult;
};

export type BatchSimulationProgress = {
  completedRuns: number;
  totalRuns: number;
};

export type BatchSimulationOptions = {
  /** Receives an exact completed-run count at safe UI update points. */
  onProgress?: (progress: BatchSimulationProgress) => void;
  /** Optional full race result hook for developer diagnostics. */
  onRunComplete?: (result: RaceResult, runIndex: number) => void;
  /** Captures per-skill debug detail for every run instead of only the first. */
  debugSkillsEveryRun?: boolean;
  /** Yield cadence for long batches. Defaults to roughly 100 visible updates. */
  yieldEvery?: number;
  /** Opt-in experimental profile passed to each race in the seed family. */
  tuning?: RaceTuningOverrides;
};

export type BatchRunSummary = {
  index: number;
  seed: string;
  placements: RaceResult["placements"];
  skillEvents: RaceResult["skillEvents"];
};

type CompactRace = Pick<RaceResult, "seed" | "placements" | "runners" | "skillEvents" | "skillDebug">;

function compactRace(race: RaceResult, keepDebug: boolean): CompactRace {
  return { seed: race.seed, placements: race.placements, runners: race.runners, skillEvents: race.skillEvents, skillDebug: keepDebug ? race.skillDebug : undefined };
}

export function createRaceBatchLogDocument(batch: RaceBatchResult): RaceBatchLogDocument {
  return {
    version: 1,
    kind: "race-batch",
    exportedAt: new Date().toISOString(),
    batch,
  };
}

/** Runs a deterministic seed family and retains only compact per-run summaries. */
export function simulateRaceBatch(
  setup: RaceSetup,
  catalog: BatchCatalog,
  runCount: number,
  options: Pick<BatchSimulationOptions, "tuning"> = {},
): RaceBatchResult {
  validateRunCount(runCount);
  const races = runSeedFamily(setup, catalog, runCount, options.tuning);
  return summarizeBatch(setup, races);
}

/**
 * Runs the same deterministic seed family while yielding to the event loop so
 * a caller can render accurate progress during large analyses.
 */
export async function simulateRaceBatchWithProgress(
  setup: RaceSetup,
  catalog: BatchCatalog,
  runCount: number,
  options: BatchSimulationOptions = {},
): Promise<RaceBatchResult> {
  validateRunCount(runCount);
  const races: CompactRace[] = [];
  const yieldEvery = Math.max(1, Math.floor(options.yieldEvery ?? Math.ceil(runCount / 100)));

  options.onProgress?.({ completedRuns: 0, totalRuns: runCount });
  for (let index = 0; index < runCount; index += 1) {
    const race = simulateRace(
      { ...setup, seed: createBatchSeed(setup.seed, index) },
      catalog,
      { debugSkills: options.debugSkillsEveryRun || index === 0, tuning: options.tuning },
    );
    // Retain only what aggregation/replay uses, not every tick of every race.
    races.push(compactRace(race, index === 0));
    const completedRuns = index + 1;
    options.onRunComplete?.(race, completedRuns);

    if (completedRuns === runCount || completedRuns % yieldEvery === 0) {
      options.onProgress?.({ completedRuns, totalRuns: runCount });
      if (completedRuns < runCount) await yieldToEventLoop();
    }
  }

  return summarizeBatch(setup, races);
}

function summarizeBatch(setup: RaceSetup, races: CompactRace[]): RaceBatchResult {
  const firstRace = races[0]!;
  const debugByRunner = new Map<string, NonNullable<RaceResult["skillDebug"]>>();

  for (const entry of firstRace.skillDebug ?? []) {
    debugByRunner.set(entry.runnerId, [...(debugByRunner.get(entry.runnerId) ?? []), entry]);
  }

  return {
    baseSeed: setup.seed,
    setup,
    runCount: races.length,
    runs: races.map((race, index) => ({
      index: index + 1,
      seed: race.seed,
      placements: race.placements,
      skillEvents: race.skillEvents,
    })),
    runners: setup.runners
      .map((runner) => summarizeRunner(runner.id, runner.name, races, debugByRunner.get(runner.id) ?? []))
      .sort((left, right) => left.averagePlace - right.averagePlace || left.runnerName.localeCompare(right.runnerName)),
  };
}

function runSeedFamily(
  setup: RaceSetup,
  catalog: BatchCatalog,
  runCount: number,
  tuning?: RaceTuningOverrides,
) {
  return Array.from({ length: runCount }, (_, index) =>
    compactRace(simulateRace({ ...setup, seed: createBatchSeed(setup.seed, index) }, catalog, { debugSkills: index === 0, tuning }), index === 0),
  );
}

function validateRunCount(runCount: number) {
  if (!Number.isInteger(runCount) || runCount < 1) {
    throw new Error("Batch run count must be a positive integer.");
  }
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Regenerates a detailed, inspectable replay from a compact batch run record. */
export function replayBatchRun(batch: RaceBatchResult, catalog: BatchCatalog, runIndex: number) {
  const run = batch.runs.find((candidate) => candidate.index === runIndex);

  if (!run) {
    throw new Error(`Unknown batch run ${runIndex}.`);
  }

  return simulateRace({ ...batch.setup, seed: run.seed }, catalog, { debugSkills: true });
}

function summarizeRunner(
  runnerId: string,
  runnerName: string,
  races: CompactRace[],
  debugEntries: NonNullable<RaceResult["skillDebug"]>,
): BatchRunnerSummary {
  const placements = races.map((race) => race.placements.find((placement) => placement.runnerId === runnerId)!);
  const summaries = races.map((race) => race.runners.find((runner) => runner.runnerId === runnerId)!);
  const activationCounts = new Map<string, number>();

  for (const race of races) {
    const triggered = new Set(
      race.skillEvents.filter((event) => event.runnerId === runnerId).map((event) => event.skillId),
    );
    triggered.forEach((skillId) => activationCounts.set(skillId, (activationCounts.get(skillId) ?? 0) + 1));
  }

  const finishTimes = summaries.map((summary) => summary.finishTime).sort((left, right) => left - right);
  const runs = races.map((race, index) => ({
    runIndex: index + 1,
    seed: race.seed,
    placement: race.placements.find((placement) => placement.runnerId === runnerId)!,
  }));
  const averagePlace = average(placements.map((placement) => placement.place));
  const averageFinishTime = average(summaries.map((summary) => summary.finishTime));

  return {
    runnerId,
    runnerName,
    wins: placements.filter((placement) => placement.place === 1).length,
    winRate: percentage(placements.filter((placement) => placement.place === 1).length, races.length),
    topThreeRate: percentage(placements.filter((placement) => placement.place <= 3).length, races.length),
    averagePlace,
    averageFinishTime,
    finishTimeP90: percentile(finishTimes, 0.9),
    averageRemainingStamina: average(summaries.map((summary) => summary.remainingStamina)),
    placeDistribution: createPlaceDistribution(placements, races[0]?.placements.length ?? 0),
    finishTimeDistribution: createFinishTimeDistribution(finishTimes),
    outliers: createOutliers(runs, averagePlace, averageFinishTime),
    skills: debugEntries.map((entry) => ({
      skillId: entry.skillId,
      skillName: entry.skillName,
      activationCount: activationCounts.get(entry.skillId) ?? 0,
      activationRate: percentage(activationCounts.get(entry.skillId) ?? 0, races.length),
      modeled: entry.status !== "unmodeled",
    })),
  };
}

function createPlaceDistribution(placements: RaceResult["placements"], runnerCount: number) {
  return Array.from({ length: runnerCount }, (_, index) =>
    placements.filter((placement) => placement.place === index + 1).length,
  );
}

function createFinishTimeDistribution(finishTimes: number[]): BatchDistributionBin[] {
  if (!finishTimes.length) return [];

  const minimum = finishTimes[0]!;
  const maximum = finishTimes.at(-1)!;
  const binCount = Math.min(6, Math.max(1, Math.ceil(Math.sqrt(finishTimes.length))));

  if (minimum === maximum) {
    return [{ start: minimum, end: maximum, count: finishTimes.length, rate: 100 }];
  }

  const width = (maximum - minimum) / binCount;
  const counts = Array.from({ length: binCount }, () => 0);
  for (const finishTime of finishTimes) {
    const index = Math.min(binCount - 1, Math.floor((finishTime - minimum) / width));
    counts[index]! += 1;
  }

  return counts.map((count, index) => ({
    start: minimum + width * index,
    end: index === binCount - 1 ? maximum : minimum + width * (index + 1),
    count,
    rate: percentage(count, finishTimes.length),
  }));
}

function createOutliers(
  runs: Array<{ runIndex: number; seed: string; placement: RaceResult["placements"][number] }>,
  averagePlace: number,
  averageFinishTime: number,
): BatchRunnerOutliers {
  const toReference = (run: (typeof runs)[number]): BatchRunReference => ({
    runIndex: run.runIndex,
    seed: run.seed,
    place: run.placement.place,
    finishTime: run.placement.finishTime,
  });
  const winners = runs.filter((run) => run.placement.place === 1);
  const byFinishTime = (left: (typeof runs)[number], right: (typeof runs)[number]) =>
    left.placement.finishTime - right.placement.finishTime || left.runIndex - right.runIndex;
  const worstFinish = [...runs].sort((left, right) =>
    right.placement.place - left.placement.place || right.placement.finishTime - left.placement.finishTime || left.runIndex - right.runIndex,
  )[0]!;
  const representative = [...runs].sort((left, right) =>
    Math.abs(left.placement.place - averagePlace) - Math.abs(right.placement.place - averagePlace) ||
    Math.abs(left.placement.finishTime - averageFinishTime) - Math.abs(right.placement.finishTime - averageFinishTime) ||
    left.runIndex - right.runIndex,
  )[0]!;

  return {
    fastestWin: winners.length ? toReference([...winners].sort(byFinishTime)[0]!) : null,
    slowestWin: winners.length ? toReference([...winners].sort((left, right) => byFinishTime(right, left))[0]!) : null,
    worstFinish: toReference(worstFinish),
    representative: toReference(representative),
  };
}

function createBatchSeed(baseSeed: string, index: number) {
  return `${baseSeed}::analysis-${index + 1}`;
}

function average(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);
}

function percentage(value: number, total: number) {
  return (value / Math.max(total, 1)) * 100;
}

function percentile(sortedValues: number[], percentileValue: number) {
  const index = Math.max(0, Math.ceil(sortedValues.length * percentileValue) - 1);
  return sortedValues[index] ?? 0;
}
/** V3 race-engine snapshot. */
