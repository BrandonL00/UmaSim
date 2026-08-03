import { describe, expect, it } from "vitest";
import {
  createDuelState,
  duelAccelerationBonus,
  duelTargetSpeedBonus,
  updateDuelState,
} from "../domain/race/engines/v3/dueling";

describe("V3 dueling", () => {
  it("requires sustained final-straight proximity and applies Guts-scaled bonuses", () => {
    const self = { id: "self", distanceMeters: 100, speed: 20, hpPercent: 80, lane: 0.2 };
    const rival = { id: "rival", distanceMeters: 101, speed: 20.2, hpPercent: 80, lane: 0.3 };
    const state = updateDuelState(createDuelState(), self, [self, rival], true, true, 2.5);

    expect(state.active).toBe(true);
    expect(duelTargetSpeedBonus(600)).toBeCloseTo(Math.pow(120000, 0.708) * 0.0001, 8);
    expect(duelAccelerationBonus(600)).toBeCloseTo(Math.pow(96000, 0.59) * 0.0001, 8);
  });
});
