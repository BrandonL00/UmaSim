import type { RacePhase } from "./types";
import type { Strategy } from "../../../uma/types";

export type PositionKeepMode = "normal" | "paceUp" | "paceDown";

export type PositionKeepState = {
  mode: PositionKeepMode;
  modeStartDistanceMeters: number;
  nextCheckAtSeconds: number;
};

export type PositionKeepRunner = {
  build: { strategy: Strategy };
  distanceMeters: number;
};

const strategyPriority: Record<Strategy, number> = {
  front: 0,
  pace: 1,
  late: 2,
  end: 3,
};

export function createPositionKeepState(): PositionKeepState {
  return { mode: "normal", modeStartDistanceMeters: 0, nextCheckAtSeconds: 0 };
}

export function positionKeepBounds(strategy: Strategy, courseDistance: number) {
  const courseFactor = 0.0008 * (courseDistance - 1000) + 1;
  if (strategy === "pace") return { min: 3, max: 5 * courseFactor };
  if (strategy === "late") return { min: 6.5 * courseFactor, max: 7 * courseFactor };
  if (strategy === "end") return { min: 7.5 * courseFactor, max: 8 * courseFactor };
  return null;
}

/** The current V3 approximation uses the leading runner in the frontmost style as pacemaker. */
export function findPacemaker<T extends PositionKeepRunner>(runners: T[]): T | undefined {
  const frontmostPriority = Math.min(...runners.map((runner) => strategyPriority[runner.build.strategy]));
  return runners
    .filter((runner) => strategyPriority[runner.build.strategy] === frontmostPriority)
    .sort((left, right) => right.distanceMeters - left.distanceMeters)[0];
}

export function paceUpChance(wit: number) {
  return Math.max(0, Math.min(1, (15 * Math.log10(Math.max(wit, 1) * 0.1)) / 100));
}

export function positionKeepTargetMultiplier(mode: PositionKeepMode, phase: RacePhase) {
  if (mode === "paceUp") return 1.04;
  if (mode === "paceDown") return phase === "middle" ? 0.945 : 0.915;
  return 1;
}
