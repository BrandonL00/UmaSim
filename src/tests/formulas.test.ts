import { describe, expect, it } from "vitest";
import { staminaCostPerSecond, targetSpeed } from "../domain/race/engines/v2/formulas";
import { defaultRaceTuning, resolveRaceTuning } from "../domain/race/engines/v2/tuning";

describe("race formulas", () => {
  it("formula-speed-stat-increases-target-speed", () => {
    const lower = targetSpeed(20, 700, "middle", "pace", "A", 0, defaultRaceTuning);
    const higher = targetSpeed(20, 1100, "middle", "pace", "A", 0, defaultRaceTuning);

    expect(higher).toBeGreaterThan(lower);
  });

  it("formula-phase-increases-stamina-cost", () => {
    const early = staminaCostPerSecond(22, "early", defaultRaceTuning);
    const late = staminaCostPerSecond(22, "late", defaultRaceTuning);
    const lastSpurt = staminaCostPerSecond(22, "lastSpurt", defaultRaceTuning);

    expect(late).toBeGreaterThan(early);
    expect(lastSpurt).toBeGreaterThan(late);
  });

  it("supports an explicit stat-contribution experiment without changing defaults", () => {
    const defaultSpeed = targetSpeed(20, 1000, "middle", "pace", "A", 0, defaultRaceTuning);
    const noSpeedStat = targetSpeed(
      20,
      1000,
      "middle",
      "pace",
      "A",
      0,
      resolveRaceTuning({ stat: { speedContribution: 0 } }),
    );

    expect(defaultSpeed).toBeGreaterThan(noSpeedStat);
  });
});
