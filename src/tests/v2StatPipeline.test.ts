import { describe, expect, it } from "vitest";
import { adjustStats, baseStats, raceEffectiveRawStat } from "../domain/race/engines/v2/formulas";

const allStats = (value: number) => ({ speed: value, stamina: value, power: value, guts: value, wit: value });

describe("V2 post-1200 stat pipeline", () => {
  it("halves only the displayed portion above 1200 for every base stat", () => {
    expect(raceEffectiveRawStat(1200)).toBe(1200);
    expect(raceEffectiveRawStat(1201)).toBe(1200.5);
    expect(raceEffectiveRawStat(1600)).toBe(1400);

    expect(baseStats(allStats(1600), "normal")).toEqual(allStats(1400));
  });

  it("applies the race conversion before mood", () => {
    expect(baseStats(allStats(1600), "great")).toEqual(allStats(1456));
  });

  it("uses the converted value as the starting point for course adjustment", () => {
    expect(adjustStats(allStats(1600), "normal", "firm", "turf")).toEqual(allStats(1400));
  });
});
