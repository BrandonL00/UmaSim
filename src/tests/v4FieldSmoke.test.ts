import { describe, expect, it } from "vitest";
import { catalog } from "../data/catalog";
import { generateOpponents } from "../data/generatedOpponents";
import { getRaceEngine } from "../domain/race/engineRegistry";

describe("V4 course-wide smoke", () => {
  it("runs a generated four-entrant field on every bundled Global course", () => {
    const engine = getRaceEngine("v4");
    expect(catalog.tracks.length).toBeGreaterThan(70);
    for (const track of catalog.tracks) {
      const seed = "coverage-smoke:" + track.id;
      const runners = generateOpponents({track, seed, count:Math.min(4, track.laneCount ?? 4), strength:"standard", groundCondition:"firm", weather:"sunny", season:"spring"});
      const setup = { seed, trackId:track.id, groundCondition:"firm" as const, weather:"sunny" as const, season:"spring" as const, grade:100, runners };
      const race = engine.simulateRace(setup, catalog);
      expect(race.placements,track.id).toHaveLength(runners.length);
      expect(new Set(race.placements.map(p=>p.runnerId)).size,track.id).toBe(runners.length);
      expect(race.placements.every(p=>Number.isFinite(p.finishTime)&&p.finishTime>0&&p.finishTime<260),track.id).toBe(true);
      expect(race.runners.every(r=>Number.isFinite(r.remainingStamina)&&r.remainingStamina>=0&&Number.isFinite(r.averageSpeed)&&r.averageSpeed>0),track.id).toBe(true);
    }
  }, 30_000);
});
