import type { RuntimeRunner, RunnerNeighbors } from "./engineState";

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
) {
  const preferredLane = preferredBaseLane(runnerCount);
  const currentLane = runner.spatial.lane;
  const isPressured = runner.rival.pressuredByIds.length > 0;

  if (runner.traffic.boxedIn) {
    if (!runner.traffic.outerLaneBlocked && currentLane < maxLane) {
      runner.spatial.targetLane = currentLane + laneStep;
    } else if (!runner.traffic.innerLaneBlocked && currentLane > 0) {
      runner.spatial.targetLane = currentLane - laneStep;
    } else {
      runner.spatial.targetLane = currentLane;
    }
  } else if (neighbors.blockedFront && currentLane < maxLane && !neighbors.blockedSide) {
    runner.spatial.targetLane = currentLane + laneStep;
  } else if (isPressured && currentLane < maxLane) {
    runner.spatial.targetLane = currentLane + laneStep;
  } else if (!neighbors.blockedFront && currentLane > preferredLane) {
    runner.spatial.targetLane = currentLane - laneStep;
  } else if (!neighbors.blockedFront && currentLane < preferredLane) {
    runner.spatial.targetLane = currentLane + laneStep;
  } else {
    runner.spatial.targetLane = currentLane;
  }

  const direction = getLaneMoveDirection(runner);

  if (direction === 0) {
    runner.spatial.laneVelocity = 0;
    runner.spatial.laneChangeProgress = 0;
    runner.spatial.moveLane = 0;
    return;
  }

  const laneTargetSpeed = 0.02 * (0.3 + 0.001 * power);
  const laneAcceleration = 0.03;
  const targetVelocity = Math.max(0, laneTargetSpeed + navigationBonus - laneChangeResistance);
  runner.spatial.laneVelocity = Math.min(targetVelocity, runner.spatial.laneVelocity + laneAcceleration * tickSeconds);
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
  if (runner.spatial.lane < 0.18) return 0;
  if (runner.spatial.lane < 0.55) return 1;
  return 2;
}

function preferredBaseLane(runnerCount: number) {
  return runnerCount >= 10 ? preferredCrowdedLane : preferredInnerLane;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}
/** V3 race-engine snapshot. */
