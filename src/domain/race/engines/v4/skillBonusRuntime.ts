import type { RuntimeRunner } from "./engineState";
import type { RaceTuningProfile } from "./tuning";

/** Additional effects start only after the parent skill has activated.
 * One order-gain event can extend duration/raise acceleration once per
 * simulation frame; skill-triggered increments count other activations on
 * the preceding frame. The base effect and earned increments expire together.
 */
export function updateAdditionalSkillEffects(
  runner: RuntimeRunner, changeOrder: number, previousFrame: number, second: number,
  tuning: RaceTuningProfile,
) {
  for (const effect of runner.activeEffects) {
    if (effect.expiresAt <= second || effect.startedAt === undefined || effect.startedAt >= second) continue;
    if (changeOrder < 0 && effect.orderGainDurationSeconds && (effect.durationExtensionCount ?? 0) < 3) {
      effect.expiresAt += effect.orderGainDurationSeconds;
      effect.durationExtensionCount = (effect.durationExtensionCount ?? 0) + 1;
    }
    for (const bonus of effect.additionalBonuses ?? []) {
      const available = bonus.cap - bonus.applied;
      if (available <= 0) continue;
      const earned = bonus.trigger === 1 ? Number(changeOrder < 0) :
        runner.triggers.activationHistory.filter(event =>
          event.second === previousFrame && event.second >= effect.startedAt! && event.skillId !== effect.skillId,
        ).length;
      const count = Math.min(available, earned);
      bonus.applied += count;
      if (bonus.type === 27) effect.speed += bonus.amount * count * tuning.skills.speedEffect;
      if (bonus.type === 31) effect.acceleration += bonus.amount * count * tuning.skills.accelerationEffect;
    }
  }
}
