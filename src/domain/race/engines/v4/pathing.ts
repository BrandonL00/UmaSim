import type { RuntimeRunner, RunnerNeighbors } from "./engineState";
import type { RacePhase } from "./types";

const maxLane = 1.2;
const preferredInnerLane = 0.05;
const preferredCrowdedLane = 0.2;
const laneStep = 1 / 18;

export function updateRunnerPathing(
  runner: RuntimeRunner,
  neighbors: RunnerNeighbors,
  runnerCount: number,
  power: number,
  tickSeconds: number,
  navigationBonus = 0,
  laneChangeResistance = 0,
  phase?: RacePhase,
) {
  const preferredLane = runner.positionKeep.mode === "paceDown" ? 0.18 : preferredBaseLane(runnerCount);
  const currentLane = runner.spatial.lane;
  const isPressured = runner.rival.pressuredByIds.length > 0;
  const canOuter = !runner.traffic.outerLaneBlocked && currentLane < maxLane;
  const canInner = !runner.traffic.innerLaneBlocked && currentLane > 0;
  const frontBlocked = runner.traffic.frontRivalCount > 0 || neighbors.blockedFront;
  const hold = runner.spatial.laneAvoidanceHoldSeconds ?? 0;

  // Source blocking/lane rules distinguish sides. A fixed target from a
  // skill takes precedence over ordinary escape, but cannot cross a side
  // blocker or move a runner with no HP.
  const fixedLane = runner.activeEffects.find(effect => effect.fixedLane !== undefined)?.fixedLane;
  const targetLane = runner.spatial.overtakeTargetLane;
  const visibleEscape = (phase === "late" || phase === "lastSpurt") &&
    targetLane !== undefined && Math.abs(targetLane - currentLane) < laneStep;
  if (runner.stamina <= 0) {
    runner.spatial.targetLane = currentLane;
  } else if (fixedLane !== undefined) {
    const directionBlocked = fixedLane > currentLane ? !canOuter : fixedLane < currentLane ? !canInner : false;
    runner.spatial.targetLane = directionBlocked ? currentLane : clamp(fixedLane, 0, maxLane);
  } else if (frontBlocked || visibleEscape) {
    const exitingOuter = runner.spatial.targetLane > currentLane && canOuter;
    const exitingInner = runner.spatial.targetLane < currentLane && canInner;
    if (!exitingOuter && !exitingInner) {
      runner.spatial.targetLane = canOuter ? Math.max(currentLane + laneStep, (targetLane ?? currentLane) + laneStep)
        : canInner ? Math.min(currentLane - laneStep, (targetLane ?? currentLane) - laneStep) : currentLane;
    }
    // Approximate the documented 1.5s persistence of overtake mode.
    runner.spatial.laneAvoidanceHoldSeconds = 1.5;
  } else if (isPressured && canOuter) {
    runner.spatial.targetLane = currentLane + laneStep;
  } else if (hold > 0) {
    runner.spatial.laneAvoidanceHoldSeconds = Math.max(0, hold - tickSeconds);
    if ((!canOuter && runner.spatial.targetLane > currentLane)
      || (!canInner && runner.spatial.targetLane < currentLane)) {
      runner.spatial.targetLane = currentLane;
    }
  } else if (canInner && currentLane > preferredLane) {
    runner.spatial.targetLane = Math.max(preferredLane, currentLane - laneStep);
  } else if (canOuter && currentLane < preferredLane) {
    runner.spatial.targetLane = Math.min(preferredLane, currentLane + laneStep);
  } else {
    runner.spatial.targetLane = currentLane;
  }
  runner.spatial.targetLane = clamp(runner.spatial.targetLane, 0, maxLane);

  const direction = getLaneMoveDirection(runner);

  if (direction === 0) {
    runner.spatial.laneVelocity = 0;
    runner.spatial.laneChangeProgress = 0;
    runner.spatial.moveLane = 0;
    return;
  }

  const laneTargetSpeed = 0.02 * (0.3 + 0.001 * power);
  const laneAcceleration = 0.03;
  // Traffic resistance is a dimensionless fraction. Subtracting up to 0.5
  // from a lane velocity measured in course-widths/s (~0.02–0.03) erroneously
  // froze an otherwise open escape channel. Actual side blockers above,
  // rather than crowd count, decide whether the channel is available.
  const targetVelocity = Math.max(0, laneTargetSpeed + navigationBonus) * (1 - clamp(laneChangeResistance, 0, 1));
  const previousVelocity = runner.spatial.moveLane === direction ? runner.spatial.laneVelocity : 0;
  runner.spatial.laneVelocity = Math.min(targetVelocity, previousVelocity + laneAcceleration * tickSeconds);
  runner.spatial.moveLane = direction;
  const laneDelta = runner.spatial.laneVelocity * tickSeconds;
  const targetDelta = Math.abs(runner.spatial.targetLane - currentLane);
  const travelled = Math.min(laneDelta, targetDelta);
  runner.spatial.lane = clamp(currentLane + (direction === 2 ? travelled : -travelled), 0, maxLane);
  runner.spatial.laneChangeProgress = targetDelta === 0 ? 0 : Math.min(1, travelled / targetDelta);
  runner.spatial.moveLane = getLaneMoveDirection(runner);
}

export function getLaneMoveDirection(runner: RuntimeRunner): 0 | 1 | 2 {
  if (runner.spatial.targetLane > runner.spatial.lane) {
    return 2;
  }

  if (runner.spatial.targetLane < runner.spatial.lane) {
    return 1;
  }

  return 0;
}

export function getLaneType(runner: RuntimeRunner): number {
  if (runner.spatial.lane <= 0.2) return 0;
  if (runner.spatial.lane <= 0.4) return 1;
  if (runner.spatial.lane <= 0.6) return 2;
  return 3;
}

function preferredBaseLane(runnerCount: number) {
  return runnerCount >= 10 ? preferredCrowdedLane : preferredInnerLane;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}
/** V3 race-engine snapshot. */
