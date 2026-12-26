import type { RacePhase } from "./types";
import type { Strategy } from "../../../uma/types";

/**
 * Explicit experimental multipliers for mechanics that are still approximate.
 * They are never enabled by default and must be recorded with an experiment.
 */
export type RaceTuningOverrides = {
  stat?: Partial<{
    speedContribution: number;
    powerAccelerationContribution: number;
    staminaBudget: number;
    staminaDrain: number;
  }>;
  positioning?: Partial<{
    trafficSpeedPenalty: number;
    trafficAccelerationPenalty: number;
    trafficLaneResistance: number;
    boxedInPenalty: number;
    strategyPhaseMultiplier: Partial<Record<RacePhase, Partial<Record<Strategy, number>>>>;
  }>;
  skills?: Partial<{
    speedEffect: number;
    currentSpeedEffect: number;
    accelerationEffect: number;
  }>;
};

export type RaceTuningProfile = {
  stat: Required<NonNullable<RaceTuningOverrides["stat"]>>;
  positioning: Omit<Required<NonNullable<RaceTuningOverrides["positioning"]>>, "strategyPhaseMultiplier"> & {
    strategyPhaseMultiplier: Record<RacePhase, Record<Strategy, number>>;
  };
  skills: Required<NonNullable<RaceTuningOverrides["skills"]>>;
};

const phases: RacePhase[] = ["early", "middle", "late", "lastSpurt"];
const strategies: Strategy[] = ["front", "pace", "late", "end"];

export const defaultRaceTuning: RaceTuningProfile = {
  stat: {
    speedContribution: 1,
    powerAccelerationContribution: 1,
    staminaBudget: 1,
    staminaDrain: 1,
  },
  positioning: {
    // Keep the documented absolute physical front-block speed cap in
    // traffic.ts. The old generic longitudinal reductions for side crowding
    // and boxing are experimental heuristics, not additive game mechanics.
    // Defaults off; explicit tuning profiles can still test them.
    trafficSpeedPenalty: 0,
    trafficAccelerationPenalty: 0,
    trafficLaneResistance: 1,
    boxedInPenalty: 0,
    strategyPhaseMultiplier: Object.fromEntries(
      phases.map((phase) => [phase, Object.fromEntries(strategies.map((strategy) => [strategy, 1]))]),
    ) as Record<RacePhase, Record<Strategy, number>>,
  },
  skills: {
    speedEffect: 1,
    currentSpeedEffect: 1,
    accelerationEffect: 1,
  },
};

export function resolveRaceTuning(overrides?: RaceTuningOverrides): RaceTuningProfile {
  if (!overrides) return defaultRaceTuning;

  const profile: RaceTuningProfile = {
    stat: { ...defaultRaceTuning.stat, ...overrides.stat },
    positioning: {
      ...defaultRaceTuning.positioning,
      ...overrides.positioning,
      strategyPhaseMultiplier: Object.fromEntries(phases.map((phase) => [phase, {
        ...defaultRaceTuning.positioning.strategyPhaseMultiplier[phase],
        ...overrides.positioning?.strategyPhaseMultiplier?.[phase],
      }])) as Record<RacePhase, Record<Strategy, number>>,
    },
    skills: { ...defaultRaceTuning.skills, ...overrides.skills },
  };

  for (const value of [
    ...Object.values(profile.stat),
    profile.positioning.trafficSpeedPenalty,
    profile.positioning.trafficAccelerationPenalty,
    profile.positioning.trafficLaneResistance,
    profile.positioning.boxedInPenalty,
    ...Object.values(profile.positioning.strategyPhaseMultiplier).flatMap(Object.values),
    ...Object.values(profile.skills),
  ]) {
    if (!Number.isFinite(value) || value < 0) throw new Error("Race tuning values must be finite and non-negative.");
  }

  return profile;
}
/** V3 race-engine snapshot. */
