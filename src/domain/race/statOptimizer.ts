import { opponentStatCaps } from "../../data/generatedOpponents";
import type { StatBlock, StatKey } from "../uma/types";
import { isTemporaryOpponentId } from "../uma/roster";
import { defaultRaceEngine, type BatchCatalog, type RaceEngine } from "./engineRegistry";
import type { RaceSetup } from "./engines/v4/types";
import { pairedWinInterval, winEvidence } from "./pairedUncertainty";

export const statOptimizationKeys = ["speed", "stamina", "power", "guts", "wit"] as const satisfies readonly StatKey[];
export type StatOptimizationObjective = "place" | "win" | "time";
export type StatOptimizationBounds = Record<StatKey, { min: number; max: number }>;
export type StatOptimizationRequest = {
  runnerId: string;
  budget: number;
  bounds?: Partial<Record<StatKey, { min?: number; max?: number; locked?: boolean }>>;
  objective?: StatOptimizationObjective;
  seed?: string;
  /** Number of evaluated search allocations, including the reference. */
  searchCandidates?: number;
  searchRaces?: number;
  holdoutRaces?: number;
};
export type StatOptimizationProgress = {
  completed: number;
  /** Upper bound; search can finish early when constraints leave no more candidates. */
  total: number;
  phase: "search" | "holdout";
  candidatesEvaluated: number;
};
export type StatOptimizationMetrics = {
  samples: number;
  winRate: number;
  averagePlace: number;
  averageFinishTime: number;
  exhaustionRate: number;
};
export type StatOptimizationComparison = {
  winDeltaPp: number;
  winIntervalPp: [number, number];
  winEvidence: ReturnType<typeof winEvidence>;
  placesGained: number;
  secondsSaved: number;
  winsGained: number;
  winsLost: number;
  samples: number;
  /** Held-out point estimate only, not statistical significance or game validation. */
  improved: boolean;
};
export type StatOptimizationResult = {
  runnerId: string;
  runnerName: string;
  /** Original, fixed materialized race field; all knobs except the selected runner's stats stay unchanged. */
  setup: RaceSetup;
  engineId: RaceEngine["id"];
  budget: number;
  bounds: StatOptimizationBounds;
  objective: StatOptimizationObjective;
  originalStats: StatBlock;
  baseline: { stats: StatBlock; metrics: StatOptimizationMetrics; projected: boolean };
  candidate: {
    stats: StatBlock;
    metrics: StatOptimizationMetrics;
    /** Difference from equal-budget reference. */
    delta: StatBlock;
    deltaFromOriginal: StatBlock;
  };
  comparison: StatOptimizationComparison;
  search: {
    evaluated: number;
    trainingSeeds: string[];
    holdoutSeeds: string[];
    totalRaces: number;
    step: number;
    trainingTickSeconds: number;
    holdoutTickSeconds: number;
  };
};
type Configuration = { searchCandidates: number; searchRaces: number; holdoutRaces: number };
export const defaultStatOptimizationConfiguration: Readonly<Configuration> = {
  searchCandidates: 12, searchRaces: 4, holdoutRaces: 16,
};
export const thoroughStatOptimizationConfiguration: Readonly<Configuration> = {
  searchCandidates: 24, searchRaces: 6, holdoutRaces: 32,
};
export function statOptimizationMaxRaces(request: Partial<Configuration> = {}): number {
  const config = validateConfiguration(request);
  return config.searchCandidates * config.searchRaces + 2 * config.holdoutRaces;
}

export const statTotal = (stats: StatBlock): number => statOptimizationKeys.reduce((sum, key) => sum + stats[key], 0);
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const block = (get: (key: StatKey) => number): StatBlock =>
  Object.fromEntries(statOptimizationKeys.map(key => [key, get(key)])) as StatBlock;
const statKey = (stats: StatBlock) => statOptimizationKeys.map(key => stats[key]).join("/");
const equalStats = (a: StatBlock, b: StatBlock) => statKey(a) === statKey(b);
const mean = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length;
const boundedInteger = (value: number, min: number, max: number, name: string) => {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  return value;
};

function validateConfiguration(request: Partial<Configuration>): Configuration {
  return {
    searchCandidates: boundedInteger(request.searchCandidates ?? defaultStatOptimizationConfiguration.searchCandidates, 1, 32, "Search candidates"),
    searchRaces: boundedInteger(request.searchRaces ?? defaultStatOptimizationConfiguration.searchRaces, 2, 8, "Search races"),
    holdoutRaces: boundedInteger(request.holdoutRaces ?? defaultStatOptimizationConfiguration.holdoutRaces, 4, 64, "Holdout races"),
  };
}

/** Caps are the current Global scenario's default displayed-stat caps. They can
 * be tightened per stat; a known existing stat above its scenario base cap
 * can be retained, but the optimizer never extrapolates past that observed value.
 * Locked stats retain exactly the reference value. */
export function defaultStatOptimizationConstraints(original: StatBlock, requested: StatOptimizationRequest["bounds"] = {}): StatOptimizationBounds {
  for (const key of Object.keys(requested)) if (!statOptimizationKeys.includes(key as StatKey)) {
    throw new Error(`Unknown stat constraint: ${key}.`);
  }
  return Object.fromEntries(statOptimizationKeys.map(key => {
    const originalValue = original[key];
    const cap = Math.max(opponentStatCaps[key], originalValue);
    if (!Number.isInteger(originalValue) || originalValue < 1) throw new Error(`Invalid original ${key}.`);
    const constraint = requested[key] ?? {};
    const min = boundedInteger(constraint.min ?? Math.min(100, originalValue), 1, cap, `Minimum ${key}`);
    const max = boundedInteger(constraint.max ?? cap, 1, cap, `Maximum ${key}`);
    if (min > max) throw new Error(`Minimum ${key} exceeds its maximum.`);
    if (constraint.locked) {
      if (originalValue < min || originalValue > max) throw new Error(`Locked ${key} is outside its bounds.`);
      return [key, { min: originalValue, max: originalValue }];
    }
    return [key, { min, max }];
  })) as StatOptimizationBounds;
}

/** Proportional allocation preserving the user's stat profile where possible.
 * Bounded continuous projection, then deterministic largest-remainder rounding.
 * An already-feasible equal-budget reference is preserved exactly. */
export function projectStatBudget(original: StatBlock, budget: number, bounds: StatOptimizationBounds): StatBlock {
  const minTotal = statOptimizationKeys.reduce((sum, key) => sum + bounds[key].min, 0);
  const maxTotal = statOptimizationKeys.reduce((sum, key) => sum + bounds[key].max, 0);
  boundedInteger(budget, minTotal, maxTotal, "Total stat budget");
  for (const key of statOptimizationKeys) {
    if (!Number.isInteger(original[key]) || original[key] < 1) throw new Error(`Invalid original ${key}.`);
    const cap = Math.max(opponentStatCaps[key], original[key]);
    boundedInteger(bounds[key].min, 1, cap, `Minimum ${key}`);
    boundedInteger(bounds[key].max, bounds[key].min, cap, `Maximum ${key}`);
  }
  if (statTotal(original) === budget && statOptimizationKeys.every(key => original[key] >= bounds[key].min && original[key] <= bounds[key].max)) {
    return { ...original };
  }
  if (budget === minTotal) return block(key => bounds[key].min);
  if (budget === maxTotal) return block(key => bounds[key].max);
  let low = 0;
  let high = Math.max(...statOptimizationKeys.map(key => bounds[key].max / original[key]));
  const at = (factor: number) => block(key => clamp(original[key] * factor, bounds[key].min, bounds[key].max));
  for (let i = 0; i < 64; i++) {
    const middle = (high + low) / 2;
    if (statTotal(at(middle)) > budget) high = middle;
    else low = middle;
  }
  const continuous = at(low);
  const projected = block(key => Math.floor(continuous[key]));
  const byFraction = [...statOptimizationKeys].sort((a,b) =>
    (continuous[b] - projected[b]) - (continuous[a] - projected[a]));
  let remaining = budget - statTotal(projected);
  while (remaining > 0) {
    const before = remaining;
    for (const key of byFraction) {
      if (remaining && projected[key] < bounds[key].max) {
        projected[key]++;
        remaining--;
      }
    }
    if (before === remaining) throw new Error("Unable to satisfy total stat budget.");
  }
  return projected;
}

type Outcome = { place: number; time: number; won: boolean; exhausted: boolean };
type Evaluated = { stats: StatBlock; metrics: StatOptimizationMetrics };
function metrics(outcomes: Outcome[]): StatOptimizationMetrics {
  return {
    samples: outcomes.length,
    winRate: mean(outcomes.map(o => Number(o.won))) * 100,
    averagePlace: mean(outcomes.map(o => o.place)),
    averageFinishTime: mean(outcomes.map(o => o.time)),
    exhaustionRate: mean(outcomes.map(o => Number(o.exhausted))) * 100,
  };
}
/** Deterministic tie breaks: preserve primary objective, then other outcomes.
 * Exact ties keep the original reference / earlier candidate. */
function compare(a: StatOptimizationMetrics, b: StatOptimizationMetrics, objective: StatOptimizationObjective): number {
  const place = a.averagePlace - b.averagePlace;
  const win = b.winRate - a.winRate;
  const time = a.averageFinishTime - b.averageFinishTime;
  const ordered = objective === "win" ? [win, place, time] : objective === "time" ? [time, place, win] : [place, win, time];
  return ordered.find(x => Math.abs(x) > 1e-9) ?? 0;
}
function objectiveImproved(a: StatOptimizationMetrics, b: StatOptimizationMetrics, objective: StatOptimizationObjective): boolean {
  return objective === "win" ? a.winRate > b.winRate
    : objective === "time" ? a.averageFinishTime < b.averageFinishTime - 1e-9
    : a.averagePlace < b.averagePlace - 1e-9;
}

type Move = { from: StatKey; to: StatKey; stats: StatBlock; amount: number };
function candidateMoves(stats: StatBlock, bounds: StatOptimizationBounds, step: number, seen: Set<string>): Move[] {
  const moves: Move[] = [];
  for (const from of statOptimizationKeys) for (const to of statOptimizationKeys) {
    if (from === to) continue;
    const amount = Math.min(step, stats[from] - bounds[from].min, bounds[to].max - stats[to]);
    if (amount <= 0) continue;
    const next = { ...stats, [from]: stats[from] - amount, [to]: stats[to] + amount };
    if (!seen.has(statKey(next))) moves.push({ from, to, amount, stats: next });
  }
  return moves;
}

/** Two-stage coordinate search: explore distinct donor/recipient directions first,
 * then refine promising allocations with smaller transfers. No claim of a
 * global optimum: hard budget, bounded candidate count and finite race samples. */
export async function optimizeStats(
  setup: RaceSetup,
  catalog: BatchCatalog,
  request: StatOptimizationRequest,
  options: {
    engine?: RaceEngine;
    signal?: AbortSignal;
    onProgress?: (progress: StatOptimizationProgress) => void;
    yieldBetweenRaces?: () => Promise<void>;
  } = {},
): Promise<StatOptimizationResult> {
  const engine = options.engine ?? defaultRaceEngine;
  const config = validateConfiguration(request);
  const objective = request.objective ?? "place";
  if (!["place", "win", "time"].includes(objective)) throw new Error("Invalid optimization objective.");
  // Freeze a snapshot at initiation; later UI edits won't silently change the benchmark.
  const fixed = structuredClone(setup);
  if (fixed.runners.length < 2) throw new Error("Choose a race field with at least two entrants.");
  if (new Set(fixed.runners.map(runner => runner.id)).size !== fixed.runners.length) throw new Error("Race entrant IDs must be unique.");
  const selected = fixed.runners.find(r => r.id === request.runnerId);
  if (!selected || isTemporaryOpponentId(selected.id)) throw new Error("Choose a personal Uma from the fixed race field.");
  const originalStats = { ...selected.stats };
  const bounds = defaultStatOptimizationConstraints(originalStats, request.bounds);
  const reference = projectStatBudget(originalStats, request.budget, bounds);
  const budget = request.budget;
  const step = Math.max(10, Math.round(budget * .035 / 10) * 10);
  const seed = request.seed ?? fixed.seed;
  const trainingSeeds = Array.from({ length: config.searchRaces }, (_, i) => `stat-search::${seed}::${i + 1}`);
  const holdoutSeeds = Array.from({ length: config.holdoutRaces }, (_, i) => `stat-holdout::${seed}::${i + 1}`);
  if ([...trainingSeeds,...holdoutSeeds].includes(fixed.seed)) throw new Error("Optimization seeds must be separate from race seeds.");
  const trainingTickSeconds = Math.max(.5, fixed.tickSeconds ?? engine.simulationTickSeconds);
  const holdoutTickSeconds = fixed.tickSeconds ?? engine.simulationTickSeconds;
  const maxRaces = statOptimizationMaxRaces(config);
  const yieldToBrowser = options.yieldBetweenRaces ?? (() => new Promise<void>(resolve => setTimeout(resolve, 0)));
  const checkAbort = () => { if (options.signal?.aborted) throw new DOMException("Optimization cancelled.", "AbortError"); };
  let completed = 0;
  let candidatesEvaluated = 0;
  let phase: StatOptimizationProgress["phase"] = "search";
  const reportProgress = () => options.onProgress?.({ completed, total: maxRaces, phase, candidatesEvaluated });
  async function evaluate(stats: StatBlock, seeds: string[], tickSeconds: number): Promise<Outcome[]> {
    const variant = { ...fixed, runners: fixed.runners.map(r => r.id === selected!.id ? { ...r, stats: { ...stats } } : r) };
    const outcomes: Outcome[] = [];
    for (const raceSeed of seeds) {
      checkAbort();
      const race = engine.simulateRace({ ...variant, seed: raceSeed, tickSeconds }, catalog);
      const p = race.placements.find(row => row.runnerId === selected!.id);
      const summary = race.runners.find(row => row.runnerId === selected!.id);
      if (!p || !Number.isFinite(p.finishTime) || p.finishTime <= 0 || !Number.isInteger(p.place) || p.place < 1 || p.place > fixed.runners.length) {
        throw new Error("A simulated race did not return a valid selected-entrant result.");
      }
      outcomes.push({ place: p.place, time: p.finishTime, won: p.place === 1, exhausted: Boolean(summary && summary.remainingStamina <= 1) });
      completed++;
      reportProgress();
      await yieldToBrowser();
      checkAbort();
    }
    return outcomes;
  }
  checkAbort();
  reportProgress();
  const baselineTraining = metrics(await evaluate(reference, trainingSeeds, trainingTickSeconds));
  let best: Evaluated = { stats: reference, metrics: baselineTraining };
  const seen = new Set([statKey(reference)]);
  candidatesEvaluated++;
  const donorUses = new Map<StatKey, number>();
  const receiverUses = new Map<StatKey, number>();
  // First round starts from equal-budget reference. The second round starts
  // from the best search allocation, allowing coupled changes across stats.
  const stageBudgets = [Math.ceil((config.searchCandidates - 1) * .65), Math.floor((config.searchCandidates - 1) * .35)];
  let allocated = 0;
  for (let stage = 0; stage < stageBudgets.length; stage++) {
    const anchor = stage === 0 ? reference : best.stats;
    const size = stage === 0 ? step : Math.max(1, Math.round(step / 2));
    const stageLimit = stageBudgets[stage] + (stage === 1 ? stageBudgets[0] - allocated : 0);
    for (let i = 0; i < stageLimit; i++) {
      const moves = candidateMoves(anchor, bounds, size, seen);
      if (!moves.length) break;
      // Diversify donors and recipients instead of letting stat enumeration
      // monopolize the limited mobile search budget.
      moves.sort((a,b) => (donorUses.get(a.from) ?? 0) + (receiverUses.get(a.to) ?? 0)
        - (donorUses.get(b.from) ?? 0) - (receiverUses.get(b.to) ?? 0)
        || b.amount - a.amount);
      const move = moves[0];
      seen.add(statKey(move.stats));
      donorUses.set(move.from, (donorUses.get(move.from) ?? 0) + 1);
      receiverUses.set(move.to, (receiverUses.get(move.to) ?? 0) + 1);
      const measured = metrics(await evaluate(move.stats, trainingSeeds, trainingTickSeconds));
      candidatesEvaluated++;
      if (stage === 0) allocated++;
      if (compare(measured, best.metrics, objective) < 0) best = { stats: move.stats, metrics: measured };
    }
  }
  // Commit to exactly one finalist *before* seeing any holdout races. Never
  // re-select based on holdout scores; disclose no improvement if it fails.
  const finalist = { ...best.stats };
  phase = "holdout";
  reportProgress();
  const baselineOutcomes = await evaluate(reference, holdoutSeeds, holdoutTickSeconds);
  const candidateOutcomes = equalStats(finalist, reference)
    ? baselineOutcomes
    : await evaluate(finalist, holdoutSeeds, holdoutTickSeconds);
  const baseline = metrics(baselineOutcomes);
  const candidate = metrics(candidateOutcomes);
  let winsGained = 0;
  let winsLost = 0;
  for (let i = 0; i < holdoutSeeds.length; i++) {
    winsGained += Number(candidateOutcomes[i].won && !baselineOutcomes[i].won);
    winsLost += Number(baselineOutcomes[i].won && !candidateOutcomes[i].won);
  }
  const winIntervalPp = pairedWinInterval(winsGained, winsLost, holdoutSeeds.length);
  checkAbort();
  return {
    runnerId: selected.id, runnerName: selected.buildName || selected.name, setup: fixed,
    engineId: engine.id, budget, bounds, objective, originalStats,
    baseline: { stats: reference, metrics: baseline, projected: !equalStats(reference, originalStats) },
    candidate: {
      stats: finalist, metrics: candidate,
      delta: block(key => finalist[key] - reference[key]),
      deltaFromOriginal: block(key => finalist[key] - originalStats[key]),
    },
    comparison: {
      winDeltaPp: (winsGained - winsLost) / holdoutSeeds.length * 100, winIntervalPp, winEvidence: winEvidence(winIntervalPp),
      placesGained: baseline.averagePlace - candidate.averagePlace,
      secondsSaved: baseline.averageFinishTime - candidate.averageFinishTime,
      winsGained,winsLost,samples:holdoutSeeds.length, improved: objectiveImproved(candidate, baseline, objective),
    },
    search: {
      evaluated: candidatesEvaluated, trainingSeeds, holdoutSeeds, totalRaces: completed, step, trainingTickSeconds, holdoutTickSeconds,
    },
  };
}
