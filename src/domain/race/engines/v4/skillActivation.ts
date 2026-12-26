import { keyedRandom } from "./random";

/**
 * Every non-passive skill receives one pre-race Wit check. The game uses the
 * build's Base Wit rather than a temporary in-race stat bonus.
 */
export function calculateSkillActivationChance(baseWit: number) {
  return Math.max(0.2, Math.min(1, 1 - 90 / Math.max(baseWit, 1)));
}

export type SkillActivationRoll = {
  chance: number;
  passed: boolean;
};

export function rollSkillActivation(baseWit: number, random: () => number): SkillActivationRoll {
  const chance = calculateSkillActivationChance(baseWit);
  return { chance, passed: random() < chance };
}

/** Uses an isolated deterministic roll so adding proc checks does not perturb race RNG. */
export function rollSeededSkillActivation(baseWit: number, seed: string, runnerId: string, skillId: string): SkillActivationRoll {
  return rollSkillActivation(baseWit, () => keyedRandom(seed, runnerId, "skill-activation", skillId));
}
/** V4 race-engine snapshot. */
