import { describe, expect, it } from "vitest";
import { chooseSpurtPlan, createSpurtCandidates } from "../domain/race/engines/v3/spurtPlan";

describe("V3 delayed-spurt planner", () => {
  const baseInput = {
    currentDistanceMeters: 0,
    courseDistanceMeters: 1000,
    finalLegTargetSpeed: 20,
    maxSpurtSpeed: 22,
    hpDrainPerMeter: (speed: number) => speed / 10,
  };

  it("starts the maximum spurt immediately when it is HP-feasible through the 60m cutoff", () => {
    const plan = chooseSpurtPlan({ ...baseInput, currentHp: 2100, wit: 0, random: () => 0 });

    expect(plan.startDistanceMeters).toBe(0);
    expect(plan.targetSpeed).toBe(22);
  });

  it("derives a delayed start from projected HP drain and ranks candidates by finish time", () => {
    const candidates = createSpurtCandidates({ ...baseInput, currentHp: 1900 });
    const plan = chooseSpurtPlan({ ...baseInput, currentHp: 1900, wit: 0, random: () => 0 });

    expect(candidates[0]?.targetSpeed).toBe(22);
    expect(candidates[0]?.startDistanceMeters).toBeCloseTo(840, 8);
    expect(plan.startDistanceMeters).toBeCloseTo(840, 8);
    expect(plan.targetSpeed).toBe(22);
  });

  it("uses Wit rolls in ranked order and falls back to the slowest candidate", () => {
    const plan = chooseSpurtPlan({ ...baseInput, currentHp: 1900, wit: 0, random: () => 1 });

    expect(plan.targetSpeed).toBe(20);
  });
});
