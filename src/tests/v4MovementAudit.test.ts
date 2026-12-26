import { describe, expect, it } from "vitest";
import { catalog } from "../data/catalog";
import type { Skill } from "../domain/skills/types";
import type { RunnerBuild } from "../domain/uma/types";
import type { RuntimeRunner, StandingSnapshot } from "../domain/race/engines/v4/engineState";
import { advanceLongitudinalSpeed, baseStats, baseSpeed, targetSpeed } from "../domain/race/engines/v4/formulas";
import { createPositionKeepState, updatePositionKeep } from "../domain/race/engines/v4/positionKeep";
import { chooseSpurtPlan } from "../domain/race/engines/v4/spurtPlan";
import { simulateRace } from "../domain/race/engines/v4/simulateRace";
import { buildTrafficSnapshot } from "../domain/race/engines/v4/traffic";
import { defaultRaceTuning } from "../domain/race/engines/v4/tuning";
import type { RaceSetup, Track } from "../domain/race/engines/v4/types";

const baseSpurt = {
  currentDistanceMeters: 0, courseDistanceMeters: 1000,
  finalLegTargetSpeed: 20, maxSpurtSpeed: 22,
  hpDrainPerMeter: (speed: number) => speed / 10, wit: 0,
};
const advance = (args: Partial<Parameters<typeof advanceLongitudinalSpeed>[0]> = {}) =>
  advanceLongitudinalSpeed({
    speed: 22, target: 20, accel: 0.5, decel: 0.8, seconds: 0.5,
    minSpeed: 17.4, dashCap: 17, startDash: false,
    blockerCap: Infinity, ...args,
  });

describe("V4 movement correctness audit", () => {
  it("guarantees immediate max spurt with sufficient HP even if every Wit roll would fail", () => {
    const plan = chooseSpurtPlan({ ...baseSpurt, currentHp: 2068, random: () => {
      throw new Error("Wit RNG should not be consulted at full stamina");
    } });
    expect(plan.targetSpeed).toBe(22);
    expect(plan.startDistanceMeters).toBe(0);
  });

  it("still rolls delayed or slower candidates if max speed is unaffordable", () => {
    const badRolls = chooseSpurtPlan({ ...baseSpurt, currentHp: 1900, random: () => 0.99 });
    expect(badRolls.targetSpeed).toBe(20);
    const goodRolls = chooseSpurtPlan({ ...baseSpurt, currentHp: 1900, random: () => 0 });
    expect(goodRolls.startDistanceMeters).toBeCloseTo(840, 8);
    expect(goodRolls.targetSpeed).toBe(22);
  });

  it("decelerates toward a lower target, never snaps down unless physically blocked", () => {
    expect(advance()).toBeCloseTo(21.6, 8);
    expect(advance({ speed: 20.1 })).toBe(20);
    expect(advance({ blockerCap: 19 })).toBe(19);
    expect(advance({ speed: 18, target: 20 })).toBeCloseTo(18.25, 8);
    expect(advance({ seconds: 0 })).toBe(22);
  });

  it("applies +24 only during initial dash; minimum speed floor applies after dash", () => {
    expect(advance({ speed: 3, startDash: true })).toBeCloseTo(15.25, 8);
    expect(advance({ speed: 15, startDash: true })).toBe(17);
    expect(advance({ speed: 15, startDash: false })).toBe(17.4);
    expect(advance({ speed: 17, startDash: false })).toBeCloseTo(17.4, 8);
  });

  it("computes physical block cap from closest blocker's actual speed, not own target", () => {
    function runner(id: string, lane: number, distanceMeters: number, speed: number, currentSpeed = 0) {
      return {
        build: { id }, distanceMeters, speed,
        activeEffects: [{ currentSpeed }], spatial: { lane },
      } as RuntimeRunner;
    }
    const self = runner("self", 0.1, 100, 22);
    const closer = runner("closer", 0.12, 101, 19, 0.25);
    const farther = runner("farther", 0.1, 101.5, 21);
    const standings: StandingSnapshot[] = [
      { runner: farther, order: 1 }, { runner: closer, order: 2 }, { runner: self, order: 3 },
    ];
    const snapshot = buildTrafficSnapshot(standings, self);
    expect(snapshot.frontRivalCount).toBe(2);
    expect(snapshot.frontBlockSpeedCapFactor).toBeCloseTo(0.994, 8);
    expect(snapshot.frontBlockSpeedCap).toBeCloseTo(19.25 * 0.994, 8);
    expect(advance({ blockerCap: snapshot.frontBlockSpeedCap })).toBeCloseTo(19.25 * 0.994, 8);
  });

  const runner = (distanceMeters: number, strategy: "front" | "pace" = "front") => ({
    build: { strategy }, distanceMeters, positionKeep: createPositionKeepState(),
  });
  const evaluate = (self: ReturnType<typeof runner>, field: ReturnType<typeof runner>[], second = 0, random = () => 0, hasVelocityEffect = false) =>
    updatePositionKeep({ runner: self, field, pacemaker: field[0], phase: "early",
      courseDistance: 2400, second, wit: 1000, hasVelocityEffect, random });

  it("models the leading front speed-up and trailing front's separate overtake mode", () => {
    const leader = runner(50), challenger = runner(47);
    expect(evaluate(leader, [leader, challenger])).toBe(1.04);
    expect(leader.positionKeep.mode).toBe("speedUp");
    expect(evaluate(challenger, [leader, challenger])).toBe(1.05);
    expect(challenger.positionKeep.mode).toBe("positionOvertake");
    leader.distanceMeters = 53;
    expect(evaluate(leader, [leader, challenger], 1)).toBe(1);
    expect(leader.positionKeep.nextCheckAtSeconds).toBe(4);
    challenger.distanceMeters = 52;
    expect(evaluate(leader, [leader, challenger], 3)).toBe(1);
    expect(evaluate(leader, [leader, challenger], 4)).toBe(1.04);
  });

  it("uses a larger single-front lead limit, excludes sole entrants and closes at section 10", () => {
    const first = runner(50), pace = runner(40, "pace");
    expect(evaluate(first, [first, pace])).toBe(1.04);
    const single = runner(50);
    expect(evaluate(single, [single])).toBe(1);
    const failWit = runner(50), chasing = runner(49);
    expect(evaluate(failWit, [failWit, chasing], 0, () => 0.99)).toBe(1);
    first.distanceMeters = 1000;
    expect(evaluate(first, [first, pace], 30)).toBe(1);
  });

  it("exits pace-down on the sampled gap or a velocity effect, with cooldown", () => {
    const front = runner(100), pace = runner(98, "pace");
    expect(evaluate(pace, [front, pace])).toBe(0.915);
    expect(evaluate(pace, [front, pace], 0.5, () => 0, true)).toBe(1);
    expect(pace.positionKeep.nextCheckAtSeconds).toBe(3.5);
    expect(evaluate(pace, [front, pace], 1)).toBe(1);
    expect(evaluate(pace, [front, pace], 3.5)).toBe(0.915);
  });
});

describe("V4 movement at the full race entry point", () => {
  const track: Track = {
    id: "v4-movement-audit-track", name: "1200m test flat", distanceMeters: 1200, distanceCategory: "sprint",
    surface: "turf", direction: "straight",
    segments: [{ startMeters: 0, endMeters: 1200, kind: "straight", slope: "flat" }],
  };
  const front: RunnerBuild = {
    ...catalog.runners[0]!, id: "movement-audit-front", name: "movement audit",
    strategy: "front", mood: "normal", uniqueSkillId: "", uniqueSkillLevel: 1, skillIds: [],
    stats: { speed: 1300, stamina: 1500, power: 1300, guts: 900, wit: 1000 },
    aptitudes: {
      ...catalog.runners[0]!.aptitudes,
      strategy: { ...catalog.runners[0]!.aptitudes.strategy, front: "A" },
      distance: { ...catalog.runners[0]!.aptitudes.distance, sprint: "A" },
      surface: { ...catalog.runners[0]!.aptitudes.surface, turf: "A" },
    },
  };
  const setup: RaceSetup = { seed: "v4-movement-audit", trackId: track.id, weather: "sunny", groundCondition: "firm", season: "spring", runners: [front] };

  it("preserves natural deceleration carry-over when a short velocity skill ends", () => {
    const burst: Skill = {
      id: "audit-burst", name: "Audit burst", rarity: "normal", tags: ["green"],
      alternatives: [{ condition: { phase: "middle" }, durationSeconds: 3, effects: [{ kind: "speed", amount: 1.2 }] }],
    };
    const result = simulateRace({ ...setup, runners: [{ ...front, skillIds: [burst.id] }] }, { tracks: [track], skills: [burst] });
    const event = result.skillEvents.find(event => event.skillId === burst.id)!;
    expect(event).toBeTruthy();
    const whenExpired = result.timeline.find(tick => tick.second === event.second + 3)!;
    const beforeExpired = result.timeline.find(tick => tick.second === event.second + 2.5)!;
    expect(whenExpired.runners[0]!.speed).toBeGreaterThan(whenExpired.runners[0]!.targetSpeed);
    expect(beforeExpired.runners[0]!.speed - whenExpired.runners[0]!.speed).toBeCloseTo(0.4, 1);
  });

  it("a clean positive velocity skill improves time with ample stamina in the single-runner control", () => {
    const burst: Skill = {
      id: "audit-burst", name: "Audit burst", rarity: "normal", tags: ["green"],
      alternatives: [{ condition: { phase: "middle" }, durationSeconds: 3, effects: [{ kind: "speed", amount: 1.2 }] }],
    };
    const withBurst = simulateRace({ ...setup, runners: [{ ...front, skillIds: [burst.id] }] }, { tracks: [track], skills: [burst] });
    const withoutBurst = simulateRace(setup, { tracks: [track], skills: [burst] });
    expect(withBurst.skillEvents.some(event => event.skillId === burst.id)).toBe(true);
    expect(withBurst.placements[0]!.finishTime).toBeLessThan(withoutBurst.placements[0]!.finishTime);
  });

  it("uses max full-spurt target as soon as a sufficiently fueled runner enters late race", () => {
    const result = simulateRace(setup, { tracks: [track], skills: [] });
    const adjusted = baseStats(front.stats, "normal");
    const expected = targetSpeed(baseSpeed(track.distanceMeters), adjusted.speed, adjusted.guts, "lastSpurt",
      "front", "A", 0, defaultRaceTuning);
    const firstSpurtTarget = result.timeline.find(tick => tick.runners[0]!.targetSpeed > 23.5);
    expect(firstSpurtTarget?.runners[0]?.targetSpeed).toBeCloseTo(expected, 1);
    expect(firstSpurtTarget?.runners[0]?.distanceMeters).toBeLessThan(850);
    expect(result.warnings).not.toContainEqual(expect.objectContaining({ code: "max_time_reached" }));
  });
});
