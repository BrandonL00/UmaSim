import { describe, expect, it } from "vitest";
import { catalog } from "../data/catalog";
import { createGlobalSkillEngineMap, type GlobalSkill } from "../data/skills";
import { createRaceRuntimeState } from "../domain/race/engines/v4/engineState";
import { keyedRandom } from "../domain/race/engines/v4/random";
import { simulateRace } from "../domain/race/engines/v4/simulateRace";
import { rollSeededSkillActivation } from "../domain/race/engines/v4/skillActivation";
import { withSkillMechanics } from "../domain/race/engines/v4/skillMetadata";
import { defaultRaceTuning } from "../domain/race/engines/v4/tuning";
import type { RaceSetup } from "../domain/race/engines/v4/types";

const track = catalog.tracks.find(t => t.id === "gt-10504")!;
const skillMap = new Map([...createGlobalSkillEngineMap()].map(([id, skill]) => [id, withSkillMechanics(skill)]));
const runner = {
  ...catalog.runners[1]!, id: "qa-passive", uniqueSkillId: "", skillIds: [] as string[],
  strategy: "front" as const, mood: "normal" as const, gateBlock: 7,
  stats: { speed: 1200, stamina: 900, power: 1000, guts: 800, wit: 100 },
};
const setup: RaceSetup = { seed: "passive-qa-0", trackId: track.id, weather: "sunny", groundCondition: "firm", runners: [runner] };
const state = (s: RaceSetup, map = skillMap) => createRaceRuntimeState(s, track, catalog.skills, map, defaultRaceTuning).runners;
const findSeed = (predicate: (seed: string) => boolean) => {
  const match = Array.from({ length: 512 }, (_, i) => "passive-qa-" + i).find(predicate);
  if (!match) throw new Error("No matching deterministic test seed");
  return match;
};
const withSkill = (skillId: string, seed = setup.seed) => ({ ...setup, seed, runners: [{ ...runner, skillIds: [skillId] }] });
const roll = (seed: string, skillId: string) => rollSeededSkillActivation(runner.stats.wit, seed, runner.id, skillId).passed;

describe("V4 passive start-state fidelity", () => {
  it("a failed Wit check on activation=1 green skills leaves stats, starting HP, delay and the entire race unchanged", () => {
    for (const id of ["gt-105601211", "gt-102602211", "gt-103102111"]) {
      const seed = findSeed(seed => !roll(seed, id));
      const a = withSkill(id, seed), b = { ...setup, seed };
      const [withState] = state(a), [withoutState] = state(b);
      expect(withState.triggers.skillActivationRolls?.[id]?.passed).toBe(false);
      expect(withState.triggers.preAppliedStatSkillIds.has(id)).toBe(false);
      expect(withState.adjustedStats).toEqual(withoutState.adjustedStats);
      expect(withState.maxStamina).toBe(withoutState.maxStamina);
      expect(withState.startDelaySeconds).toBe(withoutState.startDelaySeconds);
      expect(simulateRace(a, catalog)).toEqual(simulateRace(b, catalog));
    }
  });

  it("a successful Lucky Number Seven green is applied before HP calculation and recorded once (not applied twice)", () => {
    const id = "gt-105601211";
    const seed = findSeed(seed => roll(seed, id));
    const s = withSkill(id, seed);
    const [withState] = state(s), [withoutState] = state({ ...setup, seed });
    expect(withState.triggers.preAppliedStatSkillIds.has(id)).toBe(true);
    expect(withState.adjustedStats.stamina - withoutState.adjustedStats.stamina).toBe(80);
    expect(withState.maxStamina).toBeGreaterThan(withoutState.maxStamina);
    const race = simulateRace(s, catalog);
    expect(race.skillEvents.filter(e => e.skillId === id)).toHaveLength(1);
    expect(race.skillEvents.find(e => e.skillId === id)?.second).toBe(0);
    expect(race.runners[0].adjustedStats).toEqual(withState.adjustedStats);
  });

  it("Lucky Seven uses the same Wit and random_lot rolls for prepass and visible activation", () => {
    const id = "gt-201562";
    const key = (seed: string) => keyedRandom(seed, runner.id, "skill-trigger-profile", id);
    const seedWin = findSeed(seed => roll(seed, id) && key(seed) < .5);
    const seedMiss = findSeed(seed => roll(seed, id) && key(seed) >= .5);
    const a = withSkill(id, seedWin), b = withSkill(id, seedMiss);
    const [good] = state(a), [bad] = state(b);
    const [baselineGood] = state({ ...setup, seed: seedWin }), [baselineBad] = state({ ...setup, seed: seedMiss });
    expect(good.triggers.randomProfiles[id].randomLotRoll).toBeLessThan(50);
    expect(bad.triggers.randomProfiles[id].randomLotRoll).toBeGreaterThanOrEqual(50);
    expect(good.triggers.preAppliedStatSkillIds.has(id)).toBe(true);
    expect(good.adjustedStats.stamina - baselineGood.adjustedStats.stamina).toBe(40);
    expect(good.maxStamina).toBeGreaterThan(baselineGood.maxStamina);
    expect(bad.triggers.preAppliedStatSkillIds.has(id)).toBe(false);
    expect(bad.maxStamina).toBe(baselineBad.maxStamina);
    expect(simulateRace(a, catalog).skillEvents.filter(e => e.skillId === id)).toHaveLength(1);
    expect(simulateRace(b, catalog)).toEqual(simulateRace({ ...setup, seed: seedMiss }, catalog));
  });

  it("uses actual style/active-skill counts at initialization, not default zero", () => {
    const maverick = "gt-200272";
    const competitor = "gt-200282";
    const loneWolf = "gt-201641";
    const ally = { ...runner, id: "qa-passive-opponent", gateBlock: 6 };
    const field = { ...setup, runners: [{ ...runner, skillIds: [maverick, competitor, loneWolf] }, ally] };
    const [withState] = state(field);
    const [withoutState] = state({ ...field, runners: [runner, ally] });
    expect(withState.triggers.preAppliedStatSkillIds.has(maverick)).toBe(false);
    expect(withState.triggers.preAppliedStatSkillIds.has(competitor)).toBe(true);
    expect(withState.triggers.preAppliedStatSkillIds.has(loneWolf)).toBe(true);
    expect(withState.adjustedStats.speed - withoutState.adjustedStats.speed).toBe(40); // Lone Wolf only
    expect(withState.adjustedStats.power - withoutState.adjustedStats.power).toBe(40); // Competitive Spirit
    const race = simulateRace(field, catalog);
    expect(race.skillEvents.some(e => e.skillId === maverick)).toBe(false);
    expect(race.runners.find(r => r.runnerId === runner.id)?.adjustedStats).toEqual(withState.adjustedStats);
    const [blockedLoneWolf] = state({ ...field, runners: [field.runners[0], { ...ally, skillIds: [loneWolf] }] });
    expect(blockedLoneWolf.triggers.preAppliedStatSkillIds.has(loneWolf)).toBe(false);
  });

  it("uses a deterministic profile for custom random passive stat fixtures too", () => {
    const id = "fixture-random-passive";
    const fixture: GlobalSkill = {
      ...skillMap.get("gt-201562")!, id, activation: 0, name: "Random passive fixture",
      conditionGroups: [{
        condition: "random_lot==50", precondition: null, baseTimeMs: -1, cooldownMs: null,
        effects: [{ type: 2, value: 100000 }],
      }],
    };
    const map = new Map(skillMap).set(id, fixture);
    const seed = findSeed(seed => keyedRandom(seed, runner.id, "skill-trigger-profile", id) < .5);
    const [withState] = state(withSkill(id, seed), map);
    const [withoutState] = state({ ...setup, seed }, map);
    expect(withState.triggers.preAppliedStatSkillIds.has(id)).toBe(true);
    expect(withState.adjustedStats.stamina - withoutState.adjustedStats.stamina).toBe(10);
    expect(withState.maxStamina).toBeGreaterThan(withoutState.maxStamina);
  });
});
