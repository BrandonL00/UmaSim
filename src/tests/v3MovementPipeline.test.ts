import { describe, expect, it } from "vitest";
import {
  acceleration,
  deceleration,
  minimumSpeed,
  baseStats,
  sectionRandomSpeedBonus,
  startDashSpeedCap,
  staminaBudget,
  staminaCostPerSecond,
  targetSpeed,
} from "../domain/race/engines/v3/formulas";
import { getRacePhase } from "../domain/race/engines/v3/simulateRace";
import { defaultRaceTuning } from "../domain/race/engines/v3/tuning";
import {
  findPacemaker,
  paceUpChance,
  positionKeepBounds,
  positionKeepTargetMultiplier,
} from "../domain/race/engines/v3/positionKeep";

describe("V3 movement pipeline", () => {
  it("halves displayed stats past 1200 before mood and caps the resulting base stat", () => {
    expect(baseStats({ speed: 1600, stamina: 1200, power: 1200, guts: 1200, wit: 1200 }, "normal").speed).toBe(1400);
    expect(baseStats({ speed: 3000, stamina: 1200, power: 1200, guts: 1200, wit: 1200 }, "great").speed).toBe(2000);
  });

  it("applies the documented Wit-scaled per-section target-speed range", () => {
    expect(sectionRandomSpeedBonus(20, 800, () => 0)).toBeCloseTo(-0.07464, 5);
    expect(sectionRandomSpeedBonus(20, 800, () => 1)).toBeCloseTo(0.05536, 5);
  });

  it("does not apply the Speed-stat target bonus before late race", () => {
    const earlyLow = targetSpeed(20.4, 700, 600, "early", "pace", "A", 0, defaultRaceTuning);
    const earlyHigh = targetSpeed(20.4, 1200, 600, "early", "pace", "A", 0, defaultRaceTuning);
    const middleLow = targetSpeed(20.4, 700, 600, "middle", "pace", "A", 0, defaultRaceTuning);
    const middleHigh = targetSpeed(20.4, 1200, 600, "middle", "pace", "A", 0, defaultRaceTuning);
    const lateLow = targetSpeed(20.4, 700, 600, "late", "pace", "A", 0, defaultRaceTuning);
    const lateHigh = targetSpeed(20.4, 1200, 600, "late", "pace", "A", 0, defaultRaceTuning);

    expect(earlyHigh).toBe(earlyLow);
    expect(middleHigh).toBe(middleLow);
    expect(lateHigh).toBeGreaterThan(lateLow);
  });

  it("builds the last-spurt target from the final-leg base target", () => {
    const base = 20.4;
    const speed = 1200;
    const guts = 600;
    const statBonus = Math.sqrt(500 * speed) * 0.002;
    const gutsBonus = Math.pow(450 * guts, 0.597) * 0.0001;
    const expected = (base * 0.975 + statBonus + 0.01 * base) * 1.05 + statBonus + gutsBonus;

    expect(targetSpeed(base, speed, guts, "lastSpurt", "pace", "A", 0, defaultRaceTuning)).toBeCloseTo(expected, 8);
  });

  it("uses documented normal acceleration with phase and aptitude modifiers", () => {
    expect(acceleration(1200, false, "A", "A", "early", "front", 0, defaultRaceTuning)).toBeCloseTo(0.464758, 5);
    expect(acceleration(1200, true, "A", "A", "early", "front", 0, defaultRaceTuning)).toBeCloseTo(0.309839, 5);
    expect(acceleration(1200, false, "A", "A", "early", "pace", 0, defaultRaceTuning)).toBeCloseTo(0.457787, 5);
    expect(acceleration(1200, false, "G", "A", "early", "front", 0, defaultRaceTuning)).toBeCloseTo(0.046476, 5);
  });

  it("uses the documented start dash cap and phase deceleration", () => {
    expect(startDashSpeedCap(20.4)).toBeCloseTo(17.34, 8);
    expect(deceleration("early", false)).toBe(1.2);
    expect(deceleration("middle", false)).toBe(0.8);
    expect(deceleration("late", false)).toBe(1);
    expect(deceleration("lastSpurt", true)).toBe(1.2);
  });

  it("uses strategy and course distance for HP, and speed-relative HP drain", () => {
    expect(staminaBudget(1200, "pace", 1600, defaultRaceTuning)).toBeCloseTo(2454.4, 8);
    expect(staminaBudget(1200, "front", 1600, defaultRaceTuning)).toBeCloseTo(2512, 8);
    expect(staminaCostPerSecond(20.4, 20.4, 600, "middle", false, false, "firm", "turf", defaultRaceTuning)).toBeCloseTo(20, 8);
    expect(staminaCostPerSecond(20.4, 20.4, 600, "middle", true, false, "firm", "turf", defaultRaceTuning)).toBeCloseTo(12, 8);
    expect(staminaCostPerSecond(20.4, 20.4, 600, "middle", false, false, "heavy", "turf", defaultRaceTuning)).toBeCloseTo(20.4, 8);
    expect(staminaCostPerSecond(20.4, 20.4, 600, "middle", false, false, "soft", "dirt", defaultRaceTuning)).toBeCloseTo(20.2, 8);
    expect(minimumSpeed(20.4, 600)).toBeCloseTo(17.68641, 5);
  });

  it("uses the game's 24-section phase boundaries", () => {
    const distance = 1600;

    expect(getRacePhase(0, distance)).toBe("early");
    expect(getRacePhase(distance * (4 / 24) - 0.001, distance)).toBe("early");
    expect(getRacePhase(distance * (4 / 24), distance)).toBe("middle");
    expect(getRacePhase(distance * (16 / 24), distance)).toBe("late");
    expect(getRacePhase(distance * (20 / 24), distance)).toBe("lastSpurt");
  });

  it("uses course-scaled Position Keep distances and target modifiers", () => {
    expect(positionKeepBounds("pace", 1600)).toEqual({ min: 3, max: 7.4 });
    expect(positionKeepBounds("late", 1600)).toEqual({ min: 9.62, max: 10.36 });
    expect(positionKeepTargetMultiplier("paceDown", "early")).toBe(0.915);
    expect(positionKeepTargetMultiplier("paceDown", "middle")).toBe(0.945);
    expect(positionKeepTargetMultiplier("paceUp", "middle")).toBe(1.04);
    expect(paceUpChance(1200)).toBeCloseTo(0.31188, 5);
  });

  it("uses the leading runner in the frontmost strategy as the V3 pacemaker", () => {
    const paceLeader = { build: { strategy: "pace" as const }, distanceMeters: 30 };
    const frontRunner = { build: { strategy: "front" as const }, distanceMeters: 20 };

    expect(findPacemaker([paceLeader, frontRunner])).toBe(frontRunner);
  });
});
