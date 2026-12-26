/**
 * V3's delayed-spurt planner. The game's candidate speeds, ranking, Wit roll,
 * and 60m HP cutoff are documented. The delayed-start distance is derived from
 * projected HP drain because the game's internal candidate-distance equation
 * is not publicly known.
 */
export type SpurtPlan = {
  calculated: boolean;
  needsRecalculation: boolean;
  startDistanceMeters: number;
  targetSpeed: number;
  fullSpeed?: boolean;
  canSpurt?: boolean;
};

export type SpurtCandidate = {
  targetSpeed: number;
  startDistanceMeters: number;
  estimatedFinishSeconds: number;
};

export function createSpurtPlan(): SpurtPlan {
  return {
    calculated: false,
    needsRecalculation: false,
    startDistanceMeters: Number.POSITIVE_INFINITY,
    targetSpeed: 0,
  };
}

export function chooseSpurtPlan({
  currentDistanceMeters,
  courseDistanceMeters,
  currentHp,
  finalLegTargetSpeed,
  maxSpurtSpeed,
  hpDrainPerMeter,
  wit,
  random,
}: {
  currentDistanceMeters: number;
  courseDistanceMeters: number;
  currentHp: number;
  finalLegTargetSpeed: number;
  maxSpurtSpeed: number;
  hpDrainPerMeter: (speed: number) => number;
  wit: number;
  random: () => number;
}): SpurtPlan {
  // A sufficiently fueled runner is guaranteed the immediate maximum spurt.
  // Wit selection applies only when the maximum is not affordable. The
  // calculation intentionally projects HP to 60m before the finish.
  const distanceToHpCutoff = Math.max(0, courseDistanceMeters - 60 - currentDistanceMeters);
  if (currentHp >= hpDrainPerMeter(maxSpurtSpeed) * distanceToHpCutoff) {
    return {
      calculated: true,
      needsRecalculation: false,
      startDistanceMeters: currentDistanceMeters,
      targetSpeed: maxSpurtSpeed,
    };
  }

  const candidates = createSpurtCandidates({
    currentDistanceMeters,
    courseDistanceMeters,
    currentHp,
    finalLegTargetSpeed,
    maxSpurtSpeed,
    hpDrainPerMeter,
  });
  const acceptanceChance = Math.min(1, (15 + 0.05 * wit) / 100);
  const selected = candidates.find(() => random() < acceptanceChance) ?? candidates.at(-1)!;

  return {
    calculated: true,
    needsRecalculation: false,
    startDistanceMeters: selected.startDistanceMeters,
    targetSpeed: selected.targetSpeed,
    fullSpeed: Math.abs(selected.targetSpeed - maxSpurtSpeed) < 0.000001 && selected.startDistanceMeters <= currentDistanceMeters + 0.000001,
    canSpurt: selected.targetSpeed > finalLegTargetSpeed + 0.000001,
  };
}

export function createSpurtCandidates({
  currentDistanceMeters,
  courseDistanceMeters,
  currentHp,
  finalLegTargetSpeed,
  maxSpurtSpeed,
  hpDrainPerMeter,
}: Omit<Parameters<typeof chooseSpurtPlan>[0], "wit" | "random">): SpurtCandidate[] {
  const speeds: number[] = [];
  for (let speed = maxSpurtSpeed; speed > finalLegTargetSpeed; speed -= 0.1) {
    speeds.push(Math.max(finalLegTargetSpeed, Number(speed.toFixed(6))));
  }
  speeds.push(finalLegTargetSpeed);

  const hpCutoffDistance = Math.max(currentDistanceMeters, courseDistanceMeters - 60);
  const hpDistance = Math.max(0, hpCutoffDistance - currentDistanceMeters);
  const normalDrain = hpDrainPerMeter(finalLegTargetSpeed);

  return speeds.map((targetSpeed) => {
    const spurtDrain = hpDrainPerMeter(targetSpeed);
    const extraDrain = spurtDrain - normalDrain;
    const requiredNormalDistance = extraDrain <= 0
      ? 0
      : Math.max(0, Math.min(hpDistance, (spurtDrain * hpDistance - currentHp) / extraDrain));
    const startDistanceMeters = Math.min(hpCutoffDistance, currentDistanceMeters + requiredNormalDistance);
    const spurtDistance = Math.max(0, courseDistanceMeters - startDistanceMeters);
    const normalDistance = Math.max(0, startDistanceMeters - currentDistanceMeters);

    return {
      targetSpeed,
      startDistanceMeters,
      estimatedFinishSeconds: normalDistance / finalLegTargetSpeed + spurtDistance / targetSpeed,
    };
  }).sort((left, right) => left.estimatedFinishSeconds - right.estimatedFinishSeconds || right.targetSpeed - left.targetSpeed);
}
