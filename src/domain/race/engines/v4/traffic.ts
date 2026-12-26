import type { RuntimeRunner, StandingSnapshot } from "./engineState";
import type { RaceTuningProfile } from "./tuning";

export type TrafficRivalCandidate = {
  runner: RuntimeRunner;
  distanceGap: number;
  laneGap: number;
  score: number;
};

export type TrafficSnapshot = {
  frontRivals: TrafficRivalCandidate[];
  sideRivals: TrafficRivalCandidate[];
  frontTrafficLevel: number;
  sideTrafficLevel: number;
  crowdDensity: number;
  frontRivalCount: number;
  sideRivalCount: number;
  innerLaneBlocked: boolean;
  outerLaneBlocked: boolean;
  escapeRouteAvailable: boolean;
  boxedIn: boolean;
  /** Game-style cap from the closest runner physically blocking in front. */
  frontBlockSpeedCapFactor: number;
  /** Speed in m/s of the actual closest blocking runner, scaled by gap. */
  frontBlockSpeedCap: number;
};

export type TrafficMovementPenalty = {
  speedCapFactor: number;
  accelerationPenalty: number;
  laneChangeResistance: number;
};

export type TrafficStateLike = Pick<
  TrafficSnapshot,
  "frontTrafficLevel" | "sideTrafficLevel" | "crowdDensity" | "boxedIn" | "frontBlockSpeedCapFactor"
>;

export function buildTrafficSnapshot(
  standings: StandingSnapshot[],
  runner: RuntimeRunner,
): TrafficSnapshot {
  const frontRivals = standings
    .filter((candidate) => candidate.runner !== runner && candidate.runner.distanceMeters > runner.distanceMeters)
    .map((candidate) => createCandidate(runner, candidate.runner))
    .filter((candidate) => isFrontBlocking(candidate))
    .sort(compareCandidates);

  const sideRivals = standings
    .filter((candidate) => candidate.runner !== runner)
    .map((candidate) => createCandidate(runner, candidate.runner))
    .filter(
      (candidate) =>
        candidate.distanceGap < 1.05 &&
        candidate.laneGap < 2 / 18,
    )
    .sort(compareCandidates);

  const innerLaneBlocked = sideRivals.some((candidate) => candidate.runner.spatial.lane < runner.spatial.lane);
  const outerLaneBlocked = sideRivals.some((candidate) => candidate.runner.spatial.lane > runner.spatial.lane);
  const frontTrafficLevel = normalizeTraffic(frontRivals.length, 3);
  const sideTrafficLevel = normalizeTraffic(sideRivals.length, 2);
  const crowdDensity = normalizeTraffic(frontRivals.length + sideRivals.length, 4);
  const boxedIn = frontRivals.length > 0 && innerLaneBlocked && outerLaneBlocked;
  // The blocking runner is the closest in longitudinal distance, not the
  // lowest weighted candidate score (which also includes lane difference).
  const blocker = [...frontRivals].sort((left, right) => left.distanceGap - right.distanceGap || compareCandidates(left, right))[0];
  const frontBlockSpeedCapFactor = blocker ? 0.988 + 0.012 * (blocker.distanceGap / 2) : 1;
  const frontBlockSpeedCap = blocker
    ? Math.max(0, blocker.runner.speed + blocker.runner.activeEffects.reduce((sum, effect) => sum + effect.currentSpeed, 0))
      * frontBlockSpeedCapFactor
    : Number.POSITIVE_INFINITY;

  return {
    frontRivals,
    sideRivals,
    frontTrafficLevel,
    sideTrafficLevel,
    crowdDensity,
    frontRivalCount: frontRivals.length,
    sideRivalCount: sideRivals.length,
    innerLaneBlocked,
    outerLaneBlocked,
    escapeRouteAvailable: !boxedIn && (!innerLaneBlocked || !outerLaneBlocked),
    boxedIn,
    frontBlockSpeedCapFactor,
    frontBlockSpeedCap,
  };
}

function createCandidate(source: RuntimeRunner, target: RuntimeRunner): TrafficRivalCandidate {
  const distanceGap = Math.abs(target.distanceMeters - source.distanceMeters);
  const laneGap = Math.abs(target.spatial.lane - source.spatial.lane);

  return {
    runner: target,
    distanceGap,
    laneGap,
    score: distanceGap + laneGap * 10,
  };
}

function isFrontBlocking(candidate: TrafficRivalCandidate) {
  const laneGapLimit = (1 - 0.6 * candidate.distanceGap / 2) * (0.75 / 18);
  return candidate.distanceGap > 0 && candidate.distanceGap < 2 && candidate.laneGap <= laneGapLimit;
}

function compareCandidates(left: TrafficRivalCandidate, right: TrafficRivalCandidate) {
  return left.score - right.score || left.runner.build.id.localeCompare(right.runner.build.id);
}

function normalizeTraffic(count: number, maxCount: number) {
  return Math.min(count / maxCount, 1);
}

export function resolveTrafficMovementPenalty(
  traffic: TrafficStateLike,
  navigationBonus: number,
  tuning: RaceTuningProfile,
): TrafficMovementPenalty {
  const navigationRelief = clamp(navigationBonus * 4, 0, 0.18);
  const frontPenalty = traffic.frontTrafficLevel * 0.01 * tuning.positioning.trafficSpeedPenalty;
  const sidePenalty = traffic.sideTrafficLevel * 0.04 * tuning.positioning.trafficSpeedPenalty;
  const boxedPenalty = traffic.boxedIn ? 0.08 * tuning.positioning.boxedInPenalty : 0;
  const totalSpeedPenalty = clamp(frontPenalty + sidePenalty + boxedPenalty - navigationRelief, 0, 0.2);
  const accelerationPenalty = clamp(
    (traffic.frontTrafficLevel * 0.02 + traffic.sideTrafficLevel * 0.01 + (traffic.boxedIn ? 0.015 * tuning.positioning.boxedInPenalty : 0))
      * tuning.positioning.trafficAccelerationPenalty - navigationBonus * 0.2,
    0,
    0.05,
  );
  const laneChangeResistance = clamp(
    (traffic.sideTrafficLevel * 0.25 + (traffic.boxedIn ? 0.25 * tuning.positioning.boxedInPenalty : 0))
      * tuning.positioning.trafficLaneResistance - navigationBonus * 1.2,
    0,
    0.5,
  );

  return {
    speedCapFactor: 1 - totalSpeedPenalty,
    accelerationPenalty,
    laneChangeResistance,
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}
/** V3 race-engine snapshot. */
