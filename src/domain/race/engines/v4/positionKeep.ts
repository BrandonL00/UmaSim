import type { RacePhase } from "./types";
import type { Strategy } from "../../../uma/types";

export type PositionKeepMode = "normal" | "paceUp" | "paceDown" | "speedUp" | "positionOvertake";

export type PositionKeepState = {
  mode: PositionKeepMode;
  modeStartDistanceMeters: number;
  nextCheckAtSeconds: number;
  /** Chosen on entry to a non-runner mode, not redrawn each tick. */
  exitGapMeters: number;
  paceDownEnteredMiddle: boolean;
};

export type PositionKeepRunner = {
  build: { strategy: Strategy };
  distanceMeters: number;
  isRunaway?: boolean;
};

const strategyPriority: Record<Strategy, number> = { front: 0, pace: 1, late: 2, end: 3 };

export function createPositionKeepState(): PositionKeepState {
  return { mode: "normal", modeStartDistanceMeters: 0, nextCheckAtSeconds: 0, exitGapMeters: 0, paceDownEnteredMiddle: false };
}

export function positionKeepBounds(strategy: Strategy, courseDistance: number) {
  const courseFactor = 0.0008 * (courseDistance - 1000) + 1;
  if (strategy === "pace") return { min: 3, max: 5 * courseFactor };
  if (strategy === "late") return { min: 6.5 * courseFactor, max: 7 * courseFactor };
  if (strategy === "end") return { min: 7.5 * courseFactor, max: 8 * courseFactor };
  return null;
}

function effectivePriority(runner: PositionKeepRunner) {
  return runner.isRunaway && runner.build.strategy === "front" ? -1 : strategyPriority[runner.build.strategy];
}

export function findPacemaker<T extends PositionKeepRunner>(runners: T[]): T | undefined {
  const frontmostPriority = Math.min(...runners.map(effectivePriority));
  return runners
    .filter((runner) => effectivePriority(runner) === frontmostPriority)
    .sort((left, right) => right.distanceMeters - left.distanceMeters)[0];
}

export type PacemakerState<T> = { selected?: T; section: number; otherLeadRepicks: number; raceLeaderMode: boolean };
export function createPacemakerState<T>(): PacemakerState<T> {
  return { section: -1, otherLeadRepicks: 0, raceLeaderMode: false };
}

/**
 * Approximate replay-derived pacemaker selection: keep the selected runner
 * until she crosses another section, then re-pick. After two re-picks won by
 * a different style, use the race leader until the foremost style leads again.
 * Source: https://github.com/kachi-dev/uma-race-simulator/blob/master/docs/race_mech_diffs.md
 */
export function updatePacemaker<T extends PositionKeepRunner>(
  state: PacemakerState<T>, field: T[], courseDistance: number,
): T | undefined {
  const section = (runner: T) => Math.min(23, Math.floor(runner.distanceMeters / courseDistance * 24));
  if (state.selected && section(state.selected) === state.section) return state.selected;
  const foremost = findPacemaker(field);
  const leader = field[0];
  if (!foremost || !leader) return undefined;
  if (state.selected) {
    if (effectivePriority(leader) === effectivePriority(foremost)) {
      state.raceLeaderMode = false;
      state.otherLeadRepicks = 0;
    } else if (++state.otherLeadRepicks >= 2) {
      state.raceLeaderMode = true;
    }
  }
  state.selected = state.raceLeaderMode ? leader : foremost;
  state.section = section(state.selected);
  return state.selected;
}

export function paceUpChance(wit: number) {
  return Math.max(0, Math.min(1, (15 * Math.log10(Math.max(wit, 1) * 0.1)) / 100));
}

export function frontModeChance(wit: number) {
  return Math.max(0, Math.min(1, (20 * Math.log10(Math.max(wit, 1) * 0.1)) / 100));
}

export function positionKeepTargetMultiplier(mode: PositionKeepMode, phase: RacePhase) {
  if (mode === "paceUp" || mode === "speedUp") return 1.04;
  if (mode === "positionOvertake") return 1.05;
  if (mode === "paceDown") return phase === "middle" ? 0.945 : 0.915;
  return 1;
}

/**
 * Position keeping runs during the first 10 of 24 sections. Front modes use
 * their own leading/trailing conditions; non-front modes maintain a gap to
 * the approximate pacemaker. The remaining uncovered Pace Up
 * EX/rush-style switching rules are still unmodeled.
 * Source: https://umamusu.wiki/Game:Mechanics#Position_Keeping
 */
export function updatePositionKeep<T extends PositionKeepRunner>({
  runner, field, pacemaker, phase, courseDistance, second, wit, hasVelocityEffect, random,
}: {
  runner: T & { positionKeep: PositionKeepState };
  /** Pre-movement standings, ordered first to last. */
  field: T[];
  pacemaker: T | undefined;
  phase: RacePhase;
  courseDistance: number;
  second: number;
  wit: number;
  hasVelocityEffect: boolean;
  random: () => number;
}) {
  const state = runner.positionKeep;
  const sectionLength = Math.floor(courseDistance / 24) * (runner.isRunaway ? 3 : 1);
  const inWindow = runner.distanceMeters < courseDistance * 10 / 24;
  if (!inWindow) {
    state.mode = "normal";
    return 1;
  }
  const fronts = field.filter(candidate => candidate.build.strategy === "front" && Boolean(candidate.isRunaway) === Boolean(runner.isRunaway));
  const isFront = runner.build.strategy === "front";
  const leadLimit = runner.isRunaway ? 17.5 : fronts.length === 1 ? 12.5 : 4.5;
  const overtakeLeadLimit = runner.isRunaway ? 27.5 : 10;
  const leadGap = field.length > 1 && field[0] === runner
    ? runner.distanceMeters - field[1]!.distanceMeters : Number.NEGATIVE_INFINITY;
  const sameStyleLeadGap = fronts.length > 1 && fronts[0] === runner
    ? runner.distanceMeters - fronts[1]!.distanceMeters : Number.NEGATIVE_INFINITY;
  const gap = Math.max(0, (pacemaker?.distanceMeters ?? runner.distanceMeters) - runner.distanceMeters);
  const bounds = positionKeepBounds(runner.build.strategy, courseDistance);
  if (!isFront && (!bounds || runner === pacemaker)) {
    state.mode = "normal";
    return 1;
  }

  const expired = runner.distanceMeters - state.modeStartDistanceMeters >= sectionLength;
  const exit = state.mode === "speedUp" && leadGap >= leadLimit
    || state.mode === "positionOvertake" && sameStyleLeadGap >= overtakeLeadLimit
    || state.mode === "paceUp" && gap <= state.exitGapMeters
    || state.mode === "paceDown" && (gap >= state.exitGapMeters || hasVelocityEffect);
  if (state.mode !== "normal" && (expired || exit)) {
    state.mode = "normal";
    state.nextCheckAtSeconds = second + 3;
  }
  if (state.mode === "normal" && second + 1e-9 >= state.nextCheckAtSeconds) {
    state.nextCheckAtSeconds = second + 2;
    if (isFront) {
      if (field.length > 1 && field[0] === runner && leadGap < leadLimit && random() < frontModeChance(wit)) {
        state.mode = "speedUp";
      } else if (fronts.length > 1 && fronts[0] !== runner && random() < frontModeChance(wit)) {
        state.mode = "positionOvertake";
      }
    } else if (bounds) {
      if (gap < bounds.min && !hasVelocityEffect) {
        state.mode = "paceDown";
        state.paceDownEnteredMiddle = phase === "middle";
        const upper = phase === "middle" ? (bounds.min + bounds.max) / 2 : bounds.max;
        state.exitGapMeters = bounds.min + random() * (upper - bounds.min);
      } else if (gap > bounds.max && random() < paceUpChance(wit)) {
        state.mode = "paceUp";
        state.exitGapMeters = bounds.min + random() * (bounds.max - bounds.min);
      }
    }
    if (state.mode !== "normal") state.modeStartDistanceMeters = runner.distanceMeters;
  }
  return positionKeepTargetMultiplier(state.mode,
    state.mode === "paceDown" ? (state.paceDownEnteredMiddle ? "middle" : "early") : phase);
}
