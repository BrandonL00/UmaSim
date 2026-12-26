/**
 * Global catalogue uses numeric modifier usage IDs. These threshold values
 * are independently transcribed from public race_paramdefine parameter
 * fields and cross-checked with published per-skill descriptions. See docs.
 */
export type ScalingContext = {
  distanceDiffTop?: number;
  currentHp?: number;
  activatedPassiveSkillCount?: number;
  overtakesLateCorners?: number;
  uniqueLevelMultiplier?: number;
  randomRoll?: number;
  teamStatSums?: {speed:number;stamina:number;power:number;guts:number;wit:number};
};

export function scaleAbilityValue(value: number, usage: number, context: ScalingContext): number | undefined {
  switch (usage) {
    case 0:
    case 1:
      return value;
    case 3:
    case 4:
    case 5:
    case 6:
    case 7: {
      const name = (["speed", "stamina", "power", "guts", "wit"] as const)[usage - 3];
      const stat = context.teamStatSums?.[name];
      if (stat === undefined) return undefined;
      return value * (stat < 1200 ? .8 : stat < 1800 ? .9 : stat < 2600 ? 1 : stat < 3600 ? 1.1 : 1.2);
    }
    case 8: {
      const draw = context.randomRoll;
      if (draw === undefined) return undefined;
      // Source weights 60/30/10 and coefficients 0/.02/.04.
      return value * (draw < .6 ? 0 : draw < .9 ? .02 : .04);
    }
    case 11: {
      const n = context.overtakesLateCorners;
      if (n === undefined) return undefined;
      return value * (n < 2 ? 1 : n === 2 ? 1.1 : n === 3 ? 1.2 : 1.25);
    }
    case 14: {
      const n = context.activatedPassiveSkillCount;
      if (n === undefined) return undefined;
      return value * (n < 3 ? 0 : n <= 4 ? 1 : n === 5 ? 2 : 3);
    }
    case 19: {
      const gap = context.distanceDiffTop;
      if (gap === undefined) return undefined;
      return value + (gap >= 20 ? .1 * (context.uniqueLevelMultiplier ?? 1) : 0);
    }
    default:
      return undefined;
  }
}

export function scaleAbilityDuration(seconds: number, usage: number, context: ScalingContext): number | undefined {
  switch (usage) {
    case 0:
    case 1:
    case 4: // dynamic extension handled separately on subsequent order gains
      return seconds;
    case 2: {
      const gap = context.distanceDiffTop;
      return gap === undefined ? undefined : seconds * Math.max(.8, Math.min(1.6, gap / 62.5 + .8));
    }
    case 3: {
      const hp = context.currentHp;
      return hp === undefined ? undefined : seconds * (
        hp < 2000 ? 1 : hp < 2400 ? 1.5 : hp < 2600 ? 2 : hp < 2800 ? 2.2 :
          hp < 3000 ? 2.5 : hp < 3200 ? 3 : hp < 3500 ? 3.5 : 4
      );
    }
    default:
      return undefined;
  }
}

export function additionalActivationCap(type: number): number {
  if (type === 1 || type === 2) return 3;
  if (type === 3) return 2;
  return 0;
}
