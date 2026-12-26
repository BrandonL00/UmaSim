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
  const baseStat = (displayedStat: number) => clampStat(raceEffectiveRawStat(displayedStat) * moodFactor);

  return {
    speed: baseStat(stats.speed),
    stamina: baseStat(stats.stamina),
    power: baseStat(stats.power),
    guts: baseStat(stats.guts),
    wit: baseStat(stats.wit),
  };
}

const aptitudeSpeedModifier: Record<AptitudeRank, number> = {
  G: 0.1,
  F: 0.2,
  E: 0.4,
  D: 0.6,
  C: 0.8,
  B: 0.9,
  A: 1,
  S: 1.05,
};

// Distance and style aptitude coefficients: https://uma.guide/guides/stats
const styleWitModifier: Record<AptitudeRank,number> = {G:0.1,F:0.2,E:0.4,D:0.6,C:0.75,B:0.85,A:1,S:1.1};
/** Style affects race-mechanics Wit, not the pre-race skill activation roll.
 * Skill-provided bonuses apply after the aptitude-adjusted base. */
export function raceMechanicWit(baseWit: number, dynamicWit: number, aptitude: AptitudeRank) {
  return clampStat(baseWit * styleWitModifier[aptitude] + (dynamicWit-baseWit));
}
const groundAptitudeAccelerationModifier: Record<AptitudeRank, number> = {
  G: 0.1,
  F: 0.3,
  E: 0.5,
  D: 0.7,
  C: 0.8,
  B: 0.9,
  A: 1,
  S: 1.05,
};

const distanceAptitudeAccelerationModifier: Record<AptitudeRank, number> = {
  G: 0.4,
  F: 0.5,
  E: 0.6,
  D: 1,
  C: 1,
  B: 1,
  A: 1,
  S: 1,
};

const accelerationStrategyCoefficients: StrategyCoefficients = {
  early: { front: 1, pace: 0.985, late: 0.975, end: 0.945 },
  middle: { front: 1, pace: 1, late: 1, end: 1 },
  late: { front: 0.996, pace: 0.996, late: 1, end: 0.967 },
  lastSpurt: { front: 0.996, pace: 0.996, late: 1, end: 0.967 },
};

export function adjustStats(stats: StatBlock, mood: Mood, groundCondition: GroundCondition, surface: Surface): StatBlock {
  const base = baseStats(stats, mood);
  const heavyPenalty = groundCondition === "heavy" ? -50 : 0;
  const softPenalty = groundCondition === "soft" ? -25 : 0;
  const dirtPowerPenalty = surface === "dirt" ? -40 : 0;

  return {
    speed: clampStat(base.speed + heavyPenalty),
    stamina: base.stamina,
    power: clampStat(base.power + softPenalty + heavyPenalty + dirtPowerPenalty),
    guts: base.guts,
    wit: base.wit,
  };
}

function clampStat(value: number) {
  return Math.min(Math.max(value, 1), 2000);
}

export function baseSpeed(distanceMeters: number): number {
  return 20 - (distanceMeters - 2000) / 1000;
}

export function targetSpeed(
  base: number,
  speedStat: number,
  gutsStat: number,
  phase: RacePhase,
  strategy: Strategy,
  distanceAptitude: AptitudeRank,
  speedBonus: number,
  tuning: RaceTuningProfile,
  runaway = false,
): number {
  const statBonus = Math.sqrt(500 * speedStat) * 0.002 * aptitudeSpeedModifier[distanceAptitude] * tuning.stat.speedContribution;
  // The max last-spurt formula is built from the final-leg (phase 2) base
  // target, not from a separate last-spurt strategy coefficient.
  const baseTargetPhase = phase === "lastSpurt" ? "late" : phase;
  const runawayCoefficients = { early: 1.063, middle: 0.962, late: 0.95 } as const;
  const phaseBase = base
    * (runaway && strategy === "front" ? runawayCoefficients[baseTargetPhase] : strategyCoefficients[baseTargetPhase][strategy])
    * tuning.positioning.strategyPhaseMultiplier[baseTargetPhase][strategy];

  // Speed's ordinary stat contribution begins only in the late race. The
  // last-spurt calculation has its own additional Speed and Guts terms.
  if (phase === "early" || phase === "middle") return phaseBase + speedBonus;
  if (phase === "late") return phaseBase + statBonus + speedBonus;

  const gutsBonus = Math.pow(450 * gutsStat, 0.597) * 0.0001;
  return (phaseBase + statBonus + 0.01 * base) * 1.05 + statBonus + gutsBonus + speedBonus;
}

export function acceleration(
  powerStat: number,
  isUphill: boolean,
  surfaceAptitude: AptitudeRank,
  distanceAptitude: AptitudeRank,
  phase: RacePhase,
  strategy: Strategy,
  accelerationBonus: number,
  tuning: RaceTuningProfile,
  runaway = false,
): number {
  const base = isUphill ? 0.0004 : 0.0006;
  return base * Math.sqrt(500 * powerStat)
    * (runaway && strategy === "front" ? ({ early: 1.17, middle: 0.94, late: 0.956, lastSpurt: 0.956 })[phase] : accelerationStrategyCoefficients[phase][strategy])
    * groundAptitudeAccelerationModifier[surfaceAptitude]
    * distanceAptitudeAccelerationModifier[distanceAptitude]
    * tuning.stat.powerAccelerationContribution
    + accelerationBonus;
}

/** The game applies +24 acceleration until this start-dash threshold. */
export function startDashSpeedCap(base: number) {
  return base * 0.85;
}

export function deceleration(phase: RacePhase, outOfStamina: boolean): number {
  if (outOfStamina) return 1.2;
  if (phase === "early") return 1.2;
  if (phase === "middle") return 0.8;
  return 1;
}

const strategyStaminaCoefficients: Record<Strategy, number> = {
  front: 0.95,
  pace: 0.89,
  late: 1,
  end: 0.995,
};

/** HP is derived once at race start, rather than from a generic stat pool. */
export function staminaBudget(
  stamina: number,
  strategy: Strategy,
  courseDistance: number,
  tuning: RaceTuningProfile,
  runaway = false,
): number {
  return (0.8 * (runaway && strategy === "front" ? 0.86 : strategyStaminaCoefficients[strategy]) * stamina + courseDistance) * tuning.stat.staminaBudget;
}

export function staminaCostPerSecond(
  speed: number,
  base: number,
  guts: number,
  phase: RacePhase,
  positionKeepPaceDown: boolean,
  rushed: boolean,
  groundCondition: GroundCondition,
  surface: Surface,
  tuning: RaceTuningProfile,
): number {
  const baseDrain = 20 * Math.pow(speed - base + 12, 2) / 144;
  const positionKeepModifier = positionKeepPaceDown ? 0.6 : 1;
  const rushModifier = rushed ? 1.6 : 1;
  const gutsModifier = phase === "late" || phase === "lastSpurt"
    ? 1 + 200 / Math.sqrt(600 * guts)
    : 1;
  return baseDrain
    * positionKeepModifier
    * rushModifier
    * gutsModifier
    * hpGroundModifier(groundCondition, surface)
    * tuning.stat.staminaDrain;
}

export function minimumSpeed(base: number, guts: number) {
  return 0.85 * base + Math.sqrt(200 * guts) * 0.001;
}

/** Per-section target-speed variance. Values are percentages of base speed. */
export function sectionRandomSpeedBonus(base: number, wit: number, random: () => number) {
  const maxPercent = wit / 5500 * Math.log10(Math.max(wit, 1) * 0.1);
  const minPercent = maxPercent - 0.65;
  return base * (minPercent + random() * (maxPercent - minPercent)) / 100;
}

/** Ground's HP modifier is distinct from its Speed and Power stat modifiers. */
function hpGroundModifier(groundCondition: GroundCondition, surface: Surface) {
  if (surface === "turf") return groundCondition === "soft" || groundCondition === "heavy" ? 1.02 : 1;
  if (groundCondition === "heavy") return 1.02;
  if (groundCondition === "soft") return 1.01;
  return 1;
}
/** V3 race-engine snapshot. */

/**
 * Integrate speed toward a target, without snapping a runner already faster
 * than target down to it. Traffic blockage is a separate physical ceiling.
 * https://umamusu.wiki/Game:Mechanics#Target_Speed
 */
export function advanceLongitudinalSpeed({
  speed, target, accel, decel, seconds, minSpeed, dashCap, startDash, blockerCap,
}: {
  speed: number;
  target: number;
  accel: number;
  decel: number;
  seconds: number;
  minSpeed: number;
  dashCap: number;
  startDash: boolean;
  blockerCap: number;
}): number {
  if (seconds <= 0) return speed;
  const boundedTarget = Math.min(30, Math.max(target, minSpeed));
  const goal = startDash ? Math.min(dashCap, boundedTarget) : boundedTarget;
  const towardGoal = speed < goal
    ? Math.min(goal, speed + (accel + (startDash ? 24 : 0)) * seconds)
    : Math.max(goal, speed - decel * seconds);
  const phaseSpeed = startDash
    ? Math.min(dashCap, towardGoal)
    : Math.max(minSpeed, towardGoal);
  // A physical blocker, unlike an ordinary change to target speed, caps
  // actual movement; don't increase speed simply because a blocker is faster.
  return Math.max(0, Math.min(phaseSpeed, blockerCap));
}
