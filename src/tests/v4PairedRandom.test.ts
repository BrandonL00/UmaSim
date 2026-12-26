import { describe, expect, it } from "vitest";
import { catalog } from "../data/catalog";
import { createGlobalSkillEngineMap } from "../data/skills";
import type { Skill } from "../domain/skills/types";
import { createRaceRuntimeState } from "../domain/race/engines/v4/engineState";
import { createKeyedRandom, keyedRandom } from "../domain/race/engines/v4/random";
import { calculateSkillActivationChance, rollSeededSkillActivation } from "../domain/race/engines/v4/skillActivation";
import { simulateRace } from "../domain/race/engines/v4/simulateRace";
import { defaultRaceTuning } from "../domain/race/engines/v4/tuning";
import type { RaceSetup } from "../domain/race/engines/v4/types";
import { simulateRace as simulateV3 } from "../domain/race/engines/v3/simulateRace";

const frontCorners = "gt-201252";
const frontStraightaways = "gt-201242"; // another style speed skill with a random trigger
const front = {
  ...catalog.runners[1]!,
  id: "paired-front",
  uniqueSkillId: "",
  skillIds: [frontCorners, frontStraightaways],
  stats: { speed: 1300, stamina: 950, power: 1100, guts: 850, wit: 550 },
  strategy: "front" as const,
};
const rivals = catalog.runners.slice(2, 5).map(runner => ({ ...runner }));
const setup: RaceSetup = {
  seed: "random-test",
  trackId: catalog.tracks.find(track => track.id === "gt-10504")!.id,
  weather: "sunny",
  groundCondition: "firm",
  season: "spring",
  runners: [front, ...rivals],
};
const without = (source: RaceSetup, id: string): RaceSetup => ({
  ...source,
  runners: source.runners.map(r => r.id === front.id ? { ...r, skillIds: r.skillIds.filter(s => s !== id) } : r),
});
const engineMap = createGlobalSkillEngineMap();

describe("V4 paired random events", () => {
  it("keys streams unambiguously and does not advance another stream", () => {
    const first = createKeyedRandom("seed", "r:1", "event", 2);
    const second = createKeyedRandom("seed", "r", "1:event", 2);
    const expected = Array.from({ length: 4 }, () => first());
    expect(Array.from({ length: 4 }, () => second())).not.toEqual(expected);
    const replay = createKeyedRandom("seed", "r:1", "event", 2);
    for (let i = 0; i < 200; i++) keyedRandom("seed", "other runner", "other event", i);
    expect(Array.from({ length: 4 }, () => replay())).toEqual(expected);
  });

  it("isolates a skill window from ordering/removal and preserves the starting state", () => {
    const track = catalog.tracks.find(t => t.id === setup.trackId)!;
    const baseline = createRaceRuntimeState(setup, track, catalog.skills, engineMap, defaultRaceTuning);
    const removed = createRaceRuntimeState(without(setup, frontCorners), track, catalog.skills, engineMap, defaultRaceTuning);
    const r = baseline.runners[0]!;
    const rWithout = removed.runners[0]!;
    expect(r.triggers.randomProfiles[frontStraightaways]).toBeDefined();
    expect(Object.keys(r.triggers.randomProfiles[frontStraightaways]!).length).toBeGreaterThan(0);
    expect(r.triggers.randomProfiles[frontStraightaways]).toEqual(rWithout.triggers.randomProfiles[frontStraightaways]);
    expect(r.triggers.skillActivationRolls?.[frontStraightaways]).toEqual(rWithout.triggers.skillActivationRolls?.[frontStraightaways]);
    expect(r.speed).toBe(3);
    expect(r.speed).toBe(rWithout.speed);
    expect(r.startDelaySeconds).toBe(rWithout.startDelaySeconds);
    expect(r.rush).toEqual(rWithout.rush);
    expect(r.startOrder).toBe(rWithout.startOrder);
    expect(baseline.runners.slice(1)).toEqual(removed.runners.slice(1));
    const shuffled = { ...setup, runners: [{ ...front, skillIds: [...front.skillIds].reverse() }, ...rivals] };
    const rr = createRaceRuntimeState(shuffled, track, catalog.skills, engineMap, defaultRaceTuning).runners[0]!;
    expect(rr.triggers.randomProfiles).toEqual(r.triggers.randomProfiles);
  });

  it("uses mixed, replayable Wit rolls that match the configured chance over adjacent seeds", () => {
    const wit = 450;
    const chance = calculateSkillActivationChance(wit);
    const seeds = Array.from({ length: 1500 }, (_, i) => "paired::analysis-" + i);
    const rolls = seeds.map(seed => rollSeededSkillActivation(wit, seed, front.id, frontCorners));
    const others = seeds.map(seed => rollSeededSkillActivation(wit, seed, front.id, frontStraightaways));
    expect(rolls).toEqual(seeds.map(seed => rollSeededSkillActivation(wit, seed, front.id, frontCorners)));
    expect(rolls.filter(r => r.passed).length / rolls.length).toBeCloseTo(chance, 1);
    expect(others.filter(r => r.passed).length / others.length).toBeCloseTo(chance, 1);
    expect(rolls.some((r, i) => r.passed !== others[i]!.passed)).toBe(true);
  });

  it("keeps all trajectories and other activations identical when removed global skill fails pre-race roll", () => {
    const missSeeds = Array.from({ length: 40 }, (_, i) => "miss::analysis-" + i)
      .filter(seed => !rollSeededSkillActivation(front.stats.wit, seed, front.id, frontCorners).passed)
      .slice(0, 4);
    expect(missSeeds.length).toBe(4);
    for (const seed of missSeeds) {
      const a = simulateRace({ ...setup, seed }, catalog, { debugSkills: true });
      const b = simulateRace({ ...without(setup, frontCorners), seed }, catalog, { debugSkills: true });
      expect(a.skillDebug?.find(e => e.runnerId === front.id && e.skillId === frontCorners)?.reason).toContain("Pre-race Wit check failed");
      expect(a.skillEvents).toEqual(b.skillEvents);
      expect(a.placements).toEqual(b.placements);
      expect(a.timeline).toEqual(b.timeline);
      expect(a.runners).toEqual(b.runners);
      expect(a.skillDebug?.filter(e => e.runnerId !== front.id || e.skillId !== frontCorners)).toEqual(b.skillDebug);
    }
  });

  it("cannot change any trajectory before a non-passive corner skill activates", () => {
    const hitSeeds = Array.from({ length: 30 }, (_, i) => "activate::analysis-" + i)
      .filter(seed => rollSeededSkillActivation(front.stats.wit, seed, front.id, frontCorners).passed)
      .slice(0, 4);
    let hits = 0;
    for (const seed of hitSeeds) {
      const a = simulateRace({ ...setup, seed }, catalog);
      const b = simulateRace({ ...without(setup, frontCorners), seed }, catalog);
      const proc = a.skillEvents.find(e => e.runnerId === front.id && e.skillId === frontCorners);
      if (!proc) continue;
      hits++;
      expect(proc.second).toBeGreaterThan(0);
      const framesBeforeProc = a.timeline.filter(frame => frame.second < proc.second);
      expect(framesBeforeProc).toEqual(b.timeline.filter(frame => frame.second < proc.second));
      expect(a.skillEvents.filter(event => event.second < proc.second)).toEqual(b.skillEvents.filter(event => event.second < proc.second));
    }
    expect(hits).toBeGreaterThan(0);
  });

  it("reproduces V3 random profile leak even before either corner skill can activate", () => {
    const a = simulateV3(setup, catalog, { debugSkills: true });
    const b = simulateV3(without(setup, frontCorners), catalog, { debugSkills: true });
    expect(a.timeline[0]).not.toEqual(b.timeline[0]);
    expect(a.skillDebug?.find(e => e.runnerId === front.id && e.skillId === frontStraightaways)?.sampledTargets)
      .not.toEqual(b.skillDebug?.find(e => e.runnerId === front.id && e.skillId === frontStraightaways)?.sampledTargets);
  });

  it("does not perturb runtime rolls when an impossible-to-trigger fixture skill is added/removed", () => {
    const dummy: Skill = {
      id: "dummy-random-check",
      name: "Impossible check",
      rarity: "normal",
      tags: ["green"], // bypass pre-race Wit so the fixture's per-tick randomChance is evaluated
      alternatives: [{ condition: { phase: "middle", randomChance: 0 }, durationSeconds: 6, effects: [] }],
    };
    const fixtureCatalog = { ...catalog, skills: [...catalog.skills, dummy] };
    for (const seed of ["dummy-a", "dummy-b", "dummy-c"]) {
      const a = simulateRace({ ...setup, seed, runners: [{ ...front, skillIds: [dummy.id, ...front.skillIds] }, ...rivals] }, fixtureCatalog);
      const b = simulateRace({ ...setup, seed }, fixtureCatalog);
      expect(a.skillEvents.some(e => e.skillId === dummy.id)).toBe(false);
      expect(a).toEqual(b);
    }
  });
});
