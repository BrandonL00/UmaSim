import type { AptitudeRank, Strategy } from "../../../uma/types";

type SpotStyle = "front" | "runaway";
export type SpotParticipant = {
  id: string;
  strategy: Strategy;
  isRunaway?: boolean;
  distanceMeters: number;
  lane: number;
  guts: number;
  aptitude: AptitudeRank;
};
export type SpotGroup = { triggered: boolean; activeUntil: Map<string, number>; memberIds: Set<string> };
export type SpotStruggleState = Record<SpotStyle, SpotGroup>;

const aptitudeFactor: Record<AptitudeRank, number> = {
  S: 1.1, A: 1, B: 0.85, C: 0.75, D: 0.6, E: 0.4, F: 0.2, G: 0.1,
};

export function createSpotStruggleState(): SpotStruggleState {
  const group = (): SpotGroup => ({ triggered: false, activeUntil: new Map(), memberIds: new Set() });
  return { front: group(), runaway: group() };
}

function spotStyle(participant: SpotParticipant): SpotStyle | undefined {
  if (participant.strategy !== "front") return undefined;
  return participant.isRunaway ? "runaway" : "front";
}

export function spotStruggleTargetBonus(guts: number) {
  return Math.pow(500 * guts, 0.6) * 0.0001;
}
export function spotStruggleDuration(guts: number, aptitude: AptitudeRank) {
  return Math.sqrt(700 * guts) * 0.012 * aptitudeFactor[aptitude];
}
/** Full mutually exclusive Rushed/Spot Struggle coefficient. */
export function spotStruggleHpMultiplier(isRunaway: boolean, rushed: boolean) {
  return isRunaway ? (rushed ? 7.7 : 3.5) : (rushed ? 3.6 : 1.4);
}

export function isSpotStruggling(state: SpotStruggleState, runnerId: string) {
  return state.front.activeUntil.has(runnerId) || state.runaway.activeUntil.has(runnerId);
}

/**
 * Snapshot-based approximation of the once-per-style early competition.
 * Public Global race mechanics and replay-derived evidence identify the
 * unlock and pair thresholds, duration, HP cost and early exits. We evaluate
 * only at the app's tick resolution, not frame-exactly.
 * - https://uma.guide/guides/race-position-keep#spot-struggle
 * - https://github.com/jalbarrang/torena-sim/blob/main/docs/mechanics/README.md#spot-struggle
 * - https://github.com/kachi-dev/uma-race-simulator/blob/master/docs/race_mech_diffs.md
 */
export function updateSpotStruggle(
  state: SpotStruggleState, field: SpotParticipant[], courseDistance: number, second: number,
) {
  const fieldLeader = [...field].sort((a,b) => b.distanceMeters-a.distanceMeters)[0];
  if (!fieldLeader) return;
  const byId = new Map(field.map(runner => [runner.id, runner]));
  for (const style of ["front", "runaway"] as const) {
    const group = state[style];
    if (!group.triggered) {
      if (fieldLeader.distanceMeters < 150) continue;
      const sameStyle = field.filter(runner => spotStyle(runner) === style)
        .sort((a,b) => b.distanceMeters-a.distanceMeters);
      const leader = sameStyle[0];
      if (!leader) continue;
      // A later strategy cannot initiate while leading the frontmost group;
      // regular fronts count as a later strategy relative to Runaways.
      const leaderStyle = spotStyle(fieldLeader);
      if (fieldLeader.distanceMeters > leader.distanceMeters
        && (leaderStyle === undefined || (style === "runaway" && leaderStyle === "front"))) continue;
      // Newer replay analysis reports the same entry thresholds for both
      // styles; 5m/.416 are the separation/exit thresholds, not Runaway entry.
      const participants = sameStyle.filter(runner =>
        leader.distanceMeters-runner.distanceMeters < 3.75 && Math.abs(leader.lane-runner.lane) < 0.165,
      );
      if (participants.length < 2 || participants.every(runner => runner.distanceMeters >= 6/24*courseDistance)) continue;
      group.triggered = true;
      for (const runner of participants) {
        group.memberIds.add(runner.id);
        group.activeUntil.set(runner.id, second + spotStruggleDuration(runner.guts, runner.aptitude));
      }
    }
    if ([...group.memberIds].some(id => (byId.get(id)?.distanceMeters ?? 0) >= 8/24*courseDistance)) {
      group.activeUntil.clear();
      continue;
    }
    for (const [id, endsAt] of group.activeUntil) {
      if (second >= endsAt) group.activeUntil.delete(id);
    }
    const active = [...group.activeUntil.keys()].map(id => byId.get(id)).filter((runner): runner is SpotParticipant => Boolean(runner));
    // Another member's natural duration expiry does not terminate the
    // final member's remaining duration. Only a distance exit cascades.
    if (active.length < 2) continue;
    const dropped = active.filter(runner => {
      const peers = active.filter(peer => peer !== runner);
      return peers.every(peer => peer.distanceMeters-runner.distanceMeters >= 5)
        || peers.every(peer => Math.abs(peer.lane-runner.lane) >= 0.416);
    });
    for (const runner of dropped) group.activeUntil.delete(runner.id);
    if (dropped.length > 0 && group.activeUntil.size <= 1) group.activeUntil.clear();
  }
}
