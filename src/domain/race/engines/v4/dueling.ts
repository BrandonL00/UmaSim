export type DuelParticipant = {
  id: string;
  distanceMeters: number;
  speed: number;
  hpPercent: number;
  lane: number;
};

export type DuelState = {
  active: boolean;
  count: number;
  candidateSeconds: Record<string, number>;
  completed: boolean;
};

export function createDuelState(): DuelState {
  return {
    active: false,
    count: 0,
    candidateSeconds: {},
    completed: false,
  };
}

export function updateDuelState(
  state: DuelState,
  self: DuelParticipant,
  field: DuelParticipant[],
  isFinalStraight: boolean,
  isEligibleOrder: boolean,
  tickSeconds: number,
): DuelState {
  if (state.completed) return state;

  if (self.hpPercent < 5) {
    return {
      ...state,
      active: false,
      candidateSeconds: {},
      completed: true,
    };
  }

  if (!isFinalStraight || !isEligibleOrder) return state;

  if (state.active) {
    return state;
  }

  const candidateSeconds: Record<string, number> = {};

  for (const candidate of field) {
    if (candidate.id === self.id) continue;

    const qualifies = self.hpPercent >= 15
      && candidate.hpPercent >= 15
      && Math.abs(candidate.distanceMeters - self.distanceMeters) < 3
      && Math.abs(candidate.lane - self.lane) < 0.25
      && Math.abs(candidate.speed - self.speed) < 0.6;

    if (qualifies) {
      candidateSeconds[candidate.id] = (state.candidateSeconds[candidate.id] ?? 0) + tickSeconds;
    }
  }

  const activates = Object.values(candidateSeconds).some((seconds) => seconds > 2);

  return {
    active: activates,
    count: state.count + Number(activates),
    candidateSeconds,
    completed: false,
  };
}

export function duelTargetSpeedBonus(guts: number) {
  return Math.pow(200 * guts, 0.708) * 0.0001;
}

export function duelAccelerationBonus(guts: number) {
  return Math.pow(160 * guts, 0.59) * 0.0001;
}
/** V3 race-engine snapshot. */
