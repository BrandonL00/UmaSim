import type { RuntimeRunner, StandingSnapshot } from "./engineState";
import type { TargetedEffect } from "./globalSkillModel";
import type { RaceTuningProfile } from "./tuning";
import { areRaceOpponents } from "./teams";
import { isVisibleAhead } from "./vision";
import { extendRushDuration } from "./rush";

const strategies = ["front", "pace", "late", "end"] as const;

export function healedOnFrame(runner: RuntimeRunner, frameSecond: number) {
  return runner.triggers.activationHistory.some(event => event.recoveredStamina && event.second === frameSecond);
}

/** Target codes/details come from the exact per-effect Global payload.
 * Opponent debuffs never hit allies; limited ahead/behind sets use nearest
 * longitudinal separation and a stable tie-break. */
export function selectTargetedEffectRecipients(
  source: RuntimeRunner,
  standings: StandingSnapshot[],
  effect: TargetedEffect,
  second: number,
  previousFrameSecond: number,
): RuntimeRunner[] {
  const sorted = standings.filter(({ runner }) =>
    runner.finishTime === undefined && areRaceOpponents(source.build, runner.build),
  ).sort((a, b) => Math.abs(a.runner.distanceMeters - source.distanceMeters) - Math.abs(b.runner.distanceMeters - source.distanceMeters)
    || a.order - b.order || a.runner.build.id.localeCompare(b.runner.build.id));
  const ahead = ({ runner }: StandingSnapshot) => runner.distanceMeters > source.distanceMeters;
  const behind = ({ runner }: StandingSnapshot) => runner.distanceMeters < source.distanceMeters;
  const strategy = strategies[effect.details - 1];
  switch (effect.target) {
    case 4: return sorted.filter(({ runner }) => isVisibleAhead(source, runner, second)).slice(0, effect.details).map(({ runner }) => runner);
    case 7: return sorted.filter(({ order }) => order <= effect.details).map(({ runner }) => runner);
    case 9: return sorted.filter(ahead).slice(0, effect.details).map(({ runner }) => runner);
    case 10: return sorted.filter(behind).slice(0, effect.details).map(({ runner }) => runner);
    case 18: return sorted.filter(({ runner }) => runner.build.strategy === strategy).map(({ runner }) => runner);
    case 19: return sorted.filter(entry => ahead(entry) && entry.runner.rush.active).slice(0, effect.details).map(({ runner }) => runner);
    case 20: return sorted.filter(entry => behind(entry) && entry.runner.rush.active).slice(0, effect.details).map(({ runner }) => runner);
    case 21: return sorted.filter(({ runner }) => runner.rush.active && runner.build.strategy === strategy).map(({ runner }) => runner);
    case 23: return sorted.filter(({ runner }) => healedOnFrame(runner, previousFrameSecond)).slice(0, effect.details).map(({ runner }) => runner);
    default: return [];
  }
}

export function applyTargetedEffect(
  runner: RuntimeRunner,
  sourceId: string,
  skillId: string,
  effect: TargetedEffect,
  second: number,
  durationSeconds: number,
  tuning: RaceTuningProfile,
) {
  if (effect.type === 9) {
    runner.stamina = Math.max(0, Math.min(runner.maxStamina, runner.stamina + runner.maxStamina * effect.amount));
    return;
  }
  if (effect.type === 13) {
    runner.rush = extendRushDuration(runner.rush, effect.amount);
    return;
  }
  if (durationSeconds <= 0) return;
  if (effect.type === 8 || effect.type === 21 || effect.type === 31) {
    runner.activeEffects.push({
      skillId: `${skillId}::${sourceId}`,
      expiresAt: second + durationSeconds,
      speed: 0,
      currentSpeed: effect.type === 21 ? effect.amount * tuning.skills.currentSpeedEffect : 0,
      naturalDeceleration: false,
      acceleration: effect.type === 31 ? effect.amount * tuning.skills.accelerationEffect : 0,
      navigation: 0,
      visibility: effect.type === 8 ? effect.amount : 0,
      stats: {},
    });
  }
}
