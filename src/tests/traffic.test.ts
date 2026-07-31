import { describe, expect, it } from "vitest";
import type { RuntimeRunner, StandingSnapshot } from "../domain/race/engines/v2/engineState";
import { buildTrafficSnapshot, resolveTrafficMovementPenalty } from "../domain/race/engines/v2/traffic";
import { defaultRaceTuning, resolveRaceTuning } from "../domain/race/engines/v2/tuning";

function makeRunner(id: string, lane: number, distanceMeters: number): RuntimeRunner {
  return {
    build: {
      id,
      name: id,
      cardId: 1,
      characterId: 1,
      characterName: id,
      outfitTitle: "Base",
      buildName: `${id} Build`,
      variant: null,
      strategy: "pace",
      mood: "normal",
      uniqueSkillId: "missing",
      uniqueSkillLevel: 1,
      stats: { speed: 800, stamina: 700, power: 700, guts: 500, wit: 500 },
      aptitudes: {
        surface: { turf: "A", dirt: "G" },
        distance: { sprint: "A", mile: "A", medium: "B", long: "C" },
        strategy: { front: "C", pace: "A", late: "B", end: "D" },
      },
      skillIds: [],
    },
    adjustedStats: { speed: 800, stamina: 700, power: 700, guts: 500, wit: 500 },
    resolvedSkillIds: [],
    distanceMeters,
    speed: 10,
    targetSpeed: 10,
    stamina: 1000,
    maxStamina: 1000,
    topSpeed: 10,
    activeEffects: [],
    speedTotal: 0,
    tickCount: 0,
    staminaSpent: 0,
    startDelaySeconds: 0,
    startDelayRemainingSeconds: 0,
    isBadStart: false,
    rush: {
      scheduled: false,
      startDistanceMeters: 0,
      active: false,
      count: 0,
      elapsedSeconds: 0,
      nextEndCheckSeconds: 3,
    },
    duel: { active: false, count: 0, candidateSeconds: {} },
    spatial: {
      lastEvaluatedDistanceMeters: distanceMeters,
      lane,
      targetLane: lane,
      laneChangeProgress: 0,
      moveLane: 0,
      blockedFront: false,
      blockedFrontSeconds: 0,
      blockedSide: false,
      blockedSideSeconds: 0,
      nearCount: 0,
      infrontNearLaneTime: 0,
      behindNearLaneTime: 0,
      behindNearLaneTimeSet1: 0,
      bashinDiffInfront: null,
      bashinDiffBehind: null,
      lastOrder: 1,
      overtakeCount: 0,
      overtakesMiddle: 0,
      overtakesLateRace: 0,
      overtakesAfterFinalCorner: 0,
      hasEnteredFinalCorner: false,
      hasEnteredLastStraight: false,
      overtakeTargetSeconds: 0,
      asOvertakeTargetSeconds: 0,
      orderRateIn20Continue: true,
      orderRateIn50Continue: true,
      orderRateIn80Continue: true,
      orderRateOut40Continue: true,
      orderRateOut50Continue: true,
      orderRateOut70Continue: true,
      changeOrderHistory: [],
    },
    triggers: {
      triggeredSkillIds: new Set(),
      preAppliedStatSkillIds: new Set(),
      randomProfiles: {},
      activationHistory: [],
    },
    rival: {
      pressuredByIds: [],
      pressureTargetId: null,
    },
    traffic: {
      frontTrafficLevel: 0,
      sideTrafficLevel: 0,
      crowdDensity: 0,
      frontRivalCount: 0,
      sideRivalCount: 0,
      innerLaneBlocked: false,
      outerLaneBlocked: false,
      escapeRouteAvailable: true,
      boxedIn: false,
    },
  };
}

describe("traffic snapshot", () => {
  it("marks a runner boxed in when front and both sides are crowded", () => {
    const runner = makeRunner("self", 1, 100);
    const ahead = makeRunner("ahead", 1, 102);
    const inner = makeRunner("inner", 0, 100.8);
    const outer = makeRunner("outer", 2, 100.6);

    const standings: StandingSnapshot[] = [
      { runner: ahead, order: 1 },
      { runner: outer, order: 2 },
      { runner: inner, order: 3 },
      { runner, order: 4 },
    ];

    const traffic = buildTrafficSnapshot(standings, runner);

    expect(traffic.frontRivalCount).toBeGreaterThan(0);
    expect(traffic.sideRivalCount).toBeGreaterThanOrEqual(2);
    expect(traffic.boxedIn).toBe(true);
    expect(traffic.escapeRouteAvailable).toBe(false);
  });

  it("applies stronger movement penalties in boxed-in traffic and lets navigation offset them", () => {
    const runner = makeRunner("self", 1, 100);
    const ahead = makeRunner("ahead", 1, 102);
    const inner = makeRunner("inner", 0, 100.8);
    const outer = makeRunner("outer", 2, 100.6);

    const standings: StandingSnapshot[] = [
      { runner: ahead, order: 1 },
      { runner: outer, order: 2 },
      { runner: inner, order: 3 },
      { runner, order: 4 },
    ];

    const traffic = buildTrafficSnapshot(standings, runner);
    const noNavigation = resolveTrafficMovementPenalty(traffic, 0, defaultRaceTuning);
    const withNavigation = resolveTrafficMovementPenalty(traffic, 0.05, defaultRaceTuning);

    expect(noNavigation.speedCapFactor).toBeLessThan(1);
    expect(noNavigation.accelerationPenalty).toBeGreaterThan(0);
    expect(noNavigation.laneChangeResistance).toBeGreaterThan(0);
    expect(withNavigation.speedCapFactor).toBeGreaterThan(noNavigation.speedCapFactor);
    expect(withNavigation.accelerationPenalty).toBeLessThanOrEqual(noNavigation.accelerationPenalty);
    expect(withNavigation.laneChangeResistance).toBeLessThan(noNavigation.laneChangeResistance);
  });

  it("allows traffic severity to be disabled for a controlled positioning experiment", () => {
    const runner = makeRunner("self", 1, 100);
    const ahead = makeRunner("ahead", 1, 102);
    const inner = makeRunner("inner", 0, 100.8);
    const outer = makeRunner("outer", 2, 100.6);
    const traffic = buildTrafficSnapshot([
      { runner: ahead, order: 1 },
      { runner: outer, order: 2 },
      { runner: inner, order: 3 },
      { runner, order: 4 },
    ], runner);
    const disabled = resolveTrafficMovementPenalty(traffic, 0, resolveRaceTuning({
      positioning: {
        trafficSpeedPenalty: 0,
        trafficAccelerationPenalty: 0,
        trafficLaneResistance: 0,
        boxedInPenalty: 0,
      },
    }));

    expect(disabled).toEqual({ speedCapFactor: 1, accelerationPenalty: 0, laneChangeResistance: 0 });
  });
});
