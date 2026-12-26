import { describe, expect, it } from "vitest";
import type { RuntimeRunner, RunnerNeighbors } from "../domain/race/engines/v4/engineState";
import { updateRunnerPathing } from "../domain/race/engines/v4/pathing";
import { resolveTrafficMovementPenalty } from "../domain/race/engines/v4/traffic";
import { defaultRaceTuning, resolveRaceTuning } from "../domain/race/engines/v4/tuning";
import { createPositionKeepState } from "../domain/race/engines/v4/positionKeep";

const blocked = {
  blockedFront: true, blockedSide: true, nearCount: 3, infrontNearLane: true, behindNearLane: false,
  behindNearLaneSet1: false, bashinDiffInfront: 0.4, bashinDiffBehind: null,
} satisfies RunnerNeighbors;
function runner(innerLaneBlocked: boolean, outerLaneBlocked: boolean): RuntimeRunner {
  return {
    stamina: 100,
    activeEffects: [],
    spatial: { lane: 0.3, targetLane: 0.3, laneChangeProgress: 0, laneVelocity: 0, moveLane: 0 },
    rival: { pressuredByIds: [] },
    traffic: { frontRivalCount: 1, innerLaneBlocked, outerLaneBlocked, boxedIn: innerLaneBlocked && outerLaneBlocked },
    positionKeep: createPositionKeepState(),
  } as unknown as RuntimeRunner;
}

describe("V4 lane movement audit", () => {
  it("escapes outward with an inner blocker and inward with an outer blocker", () => {
    const innerBlocked = runner(true,false);
    updateRunnerPathing(innerBlocked, blocked, 9, 1200, 0.5, 0, 0.25);
    expect(innerBlocked.spatial.lane).toBeGreaterThan(0.3);
    const outerBlocked = runner(false,true);
    updateRunnerPathing(outerBlocked, blocked, 9, 1200, 0.5, 0, 0.25);
    expect(outerBlocked.spatial.lane).toBeLessThan(0.3);
  });
  it("does not escape through a physically blocked side", () => {
    const boxed = runner(true,true);
    updateRunnerPathing(boxed, blocked, 9, 1200, 0.5);
    expect(boxed.spatial.lane).toBe(0.3);
  });
  it("fractional crowd resistance reduces but cannot zero an open lane's movement", () => {
    const full = runner(false,false), resisted = runner(false,false);
    updateRunnerPathing(full, blocked, 9, 900, 1, 0, 0);
    updateRunnerPathing(resisted, blocked, 9, 900, 1, 0, 0.5);
    expect(resisted.spatial.lane).toBeGreaterThan(0.3);
    expect(resisted.spatial.lane).toBeLessThan(full.spatial.lane);
    expect(resisted.spatial.lane-0.3).toBeCloseTo((full.spatial.lane-0.3)/2, 8);
  });
  it("uses physical blocking rather than duplicated generic longitudinal crowd penalties by default", () => {
    const traffic = { frontTrafficLevel: 1, sideTrafficLevel: 1, crowdDensity: 1, boxedIn: true, frontBlockSpeedCapFactor: 0.99 };
    const normal = resolveTrafficMovementPenalty(traffic, 0, defaultRaceTuning);
    expect(normal.speedCapFactor).toBe(1);
    expect(normal.accelerationPenalty).toBe(0);
    expect(normal.laneChangeResistance).toBeGreaterThan(0);
    const experimental = resolveTrafficMovementPenalty(traffic, 0, resolveRaceTuning({
      positioning: {trafficSpeedPenalty: 1, trafficAccelerationPenalty: 1, boxedInPenalty: 1},
    }));
    expect(experimental.speedCapFactor).toBeLessThan(1);
    expect(experimental.accelerationPenalty).toBeGreaterThan(0);
  });
  it("holds the escape lane briefly after a block clears", () => {
    const self = runner(true, false);
    updateRunnerPathing(self, blocked, 9, 1200, 0.5);
    const firstLane = self.spatial.lane;
    self.traffic.frontRivalCount = 0;
    self.traffic.innerLaneBlocked = false;
    updateRunnerPathing(self, { ...blocked, blockedFront:false, blockedSide:false }, 9, 1200, 0.5);
    expect(self.spatial.lane).toBeGreaterThanOrEqual(firstLane);
    expect(self.spatial.laneAvoidanceHoldSeconds).toBe(1);
  });
});
