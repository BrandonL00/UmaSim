import type { GroundCondition, RacePhase, StrategyCoefficients } from "./types";
import type { AptitudeRank, Mood, StatBlock, Strategy, Surface } from "../../../uma/types";
import type { RaceTuningProfile } from "./tuning";

export const strategyCoefficients: StrategyCoefficients = {
  early: { front: 1, pace: 0.978, late: 0.938, end: 0.931 },
  middle: { front: 0.98, pace: 0.991, late: 0.998, end: 1 },
  late: { front: 0.962, pace: 0.975, late: 0.994, end: 1 },
  lastSpurt: { front: 1.04, pace: 1.045, late: 1.055, end: 1.06 },
};

const moodModifier: Record<Mood, number> = {
  awful: -0.04,
  bad: -0.02,
  normal: 0,
  good: 0.02,
  great: 0.04,
};

/**
 * Converts the displayed build stat into the value used as race input.
 * Training has already reduced gains displayed above 1200; this is the
 * separate in-race conversion and must therefore run exactly once.
 */
export function raceEffectiveRawStat(displayedStat: number): number {
  return displayedStat <= 1200 ? displayedStat : 1200 + (displayedStat - 1200) / 2;
}

/** Applies the post-1200 conversion before mood, for every base stat. */
export function baseStats(stats: StatBlock, mood: Mood): StatBlock {
  const moodFactor = 1 + moodModifier[mood];

  return {
    speed: Math.max(1, raceEffectiveRawStat(stats.speed) * moodFactor),
    stamina: Math.max(1, raceEffectiveRawStat(stats.stamina) * moodFactor),
    power: Math.max(1, raceEffectiveRawStat(stats.power) * moodFactor),
    guts: Math.max(1, raceEffectiveRawStat(stats.guts) * moodFactor),
    wit: Math.max(1, raceEffectiveRawStat(stats.wit) * moodFactor),
  };
}

const aptitudeSpeedModifier: Record<AptitudeRank, number> = {
  G: 0.7,
  F: 0.75,
  E: 0.8,
  D: 0.85,
  C: 0.9,
  B: 0.95,
  A: 1,
  S: 1.05,
};

const aptitudeAccelerationModifier: Record<AptitudeRank, number> = {
  G: 0.4,
  F: 0.5,
  E: 0.6,
  D: 0.75,
  C: 0.85,
  B: 0.95,
  A: 1,
  S: 1.05,
};

export function adjustStats(stats: StatBlock, mood: Mood, groundCondition: GroundCondition, surface: Surface): StatBlock {
  const base = baseStats(stats, mood);
  const heavyPenalty = groundCondition === "heavy" ? -50 : 0;
  const softPenalty = groundCondition === "soft" ? -25 : 0;
  const dirtPowerPenalty = surface === "dirt" ? -40 : 0;

  return {
    speed: Math.max(1, base.speed + heavyPenalty),
    stamina: base.stamina,
    power: Math.max(1, base.power + softPenalty + heavyPenalty + dirtPowerPenalty),
    guts: base.guts,
    wit: base.wit,
  };
}

export function baseSpeed(distanceMeters: number): number {
  return 20 - (distanceMeters - 2000) / 1000;
}

export function targetSpeed(
  base: number,
  speedStat: number,
  phase: RacePhase,
  strategy: Strategy,
  distanceAptitude: AptitudeRank,
  speedBonus: number,
  tuning: RaceTuningProfile,
): number {
  const statBonus = Math.sqrt(500 * speedStat) * 0.002 * aptitudeSpeedModifier[distanceAptitude] * tuning.stat.speedContribution;
  return base * strategyCoefficients[phase][strategy] * tuning.positioning.strategyPhaseMultiplier[phase][strategy]
    + statBonus + speedBonus;
}

export function acceleration(
  powerStat: number,
  isUphill: boolean,
  surfaceAptitude: AptitudeRank,
  accelerationBonus: number,
  tuning: RaceTuningProfile,
): number {
  const base = isUphill ? 0.18 : 0.24;
  return base
    + Math.sqrt(500 * powerStat) * 0.0009 * aptitudeAccelerationModifier[surfaceAptitude] * tuning.stat.powerAccelerationContribution
    + accelerationBonus;
}

export function staminaBudget(stamina: number, guts: number, tuning: RaceTuningProfile): number {
  return (stamina * 1.55 + guts * 0.35) * tuning.stat.staminaBudget;
}

export function staminaCostPerSecond(speed: number, phase: RacePhase, tuning: RaceTuningProfile): number {
  const phaseFactor = phase === "lastSpurt" ? 1.55 : phase === "late" ? 1.15 : 1;
  return Math.pow(speed / 20, 2) * 8 * phaseFactor * tuning.stat.staminaDrain;
}
/** Frozen V1 race-engine behavior. */
