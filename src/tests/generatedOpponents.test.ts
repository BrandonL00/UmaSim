import { describe, expect, it } from "vitest";
import { generateOpponents, isGeneratedOpponent, opponentStatTarget, type OpponentStrength } from "../data/generatedOpponents";
import { characterTemplates } from "../data/characters";
import { createGlobalSkillEngineMap, globalSkillOptions } from "../data/skills";
import { catalog } from "../data/catalog";
import { defaultRaceEngine } from "../domain/race/engineRegistry";
import { resolveActiveSkillIds } from "../domain/skills/selection";
import type { RunnerBuild } from "../domain/uma/types";
const medium = catalog.tracks.find(track => track.venue === "Nakayama" && track.surface === "turf" && track.distanceMeters === 2000) ?? catalog.tracks.find(track => track.surface === "turf" && track.distanceMeters === 2000)!;
const sprint = catalog.tracks.find(track => track.surface === "turf" && track.distanceCategory === "sprint")!;
const dirt = catalog.tracks.find(track => track.surface === "dirt" && track.distanceCategory === "mile")!;
const long = catalog.tracks.find(track => track.surface === "turf" && track.distanceMeters === 3200)!;
const skillMap = createGlobalSkillEngineMap();
const sum = (runners: RunnerBuild[]) => runners.reduce((acc, runner) => acc + Object.values(runner.stats).reduce((a, b) => a + b, 0), 0);
const options = {track: medium, count: 8, seed: "test-alpha", groundCondition: "firm", season: "spring", weather: "sunny"} as const;
const skillCount = (runners: RunnerBuild[]) => runners.reduce((acc, runner) => acc + resolveActiveSkillIds(runner.skillIds, globalSkillOptions).length, 0);

describe("course-aware generated opponents", () => {
  it("is deterministic for identical inputs and changes for a different seed", () => {
    const first = generateOpponents(options);
    expect(first).toEqual(generateOpponents(options));
    expect(first).not.toEqual(generateOpponents({...options, seed: "test-beta"}));
    expect(first).toHaveLength(8);
    expect(new Set(first.map(runner => runner.id)).size).toBe(8);
    expect(new Set(first.map(runner => runner.cardId)).size).toBe(8);
    expect(first.every(isGeneratedOpponent)).toBe(true);
    expect(isGeneratedOpponent({id: "field-filler-1032-123"})).toBe(true);
    expect(isGeneratedOpponent(catalog.runners[0])).toBe(false);
    expect(new Set(first.map(runner => runner.strategy)).size).toBeGreaterThan(1);
    expect(new Set(first.map(runner => JSON.stringify(runner.stats))).size).toBe(8);
  });

  it("fixed bands do not scale with player stats; matched is bounded to user stat totals and excludes fillers", () => {
    const low = {...catalog.runners[0], stats: {speed: 300, stamina: 500, power: 300, guts: 300, wit: 300}};
    const high = {...catalog.runners[0], stats: {speed: 1500, stamina: 1300, power: 1500, guts: 1300, wit: 1300}};
    expect(generateOpponents({...options, selectedRunners: [low]})).toEqual(generateOpponents({...options, selectedRunners: [high]}));
    for (const strength of ["standard", "strong"] as const) {
      expect(generateOpponents({...options, selectedRunners: [low], strength})).toEqual(generateOpponents({...options, selectedRunners: [high], strength}));
    }
    const weak = generateOpponents({...options, strength: "matched", selectedRunners: [low]});
    const strong = generateOpponents({...options, strength: "matched", selectedRunners: [high]});
    expect(sum(strong)).toBeGreaterThan(sum(weak) * 1.3);
    const filler = {...high, id: "generated-opponent-1", cardId: low.cardId};
    // Filler with same card/character doesn't alter card avoidance or selection,
    // so this isolates the matched stat reference from generated entrant stats.
    expect(generateOpponents({...options, strength: "matched", selectedRunners: [low, filler]})).toEqual(weak);
    const fallback = generateOpponents({...options, strength: "matched"});
    expect(fallback).toHaveLength(8);
    expect(sum(fallback)).toBeGreaterThan(sum(weak));
  });

  it("strong targets generate greater aggregate stats and at least as many skills", () => {
    const standard = generateOpponents(options);
    const strong = generateOpponents({...options, strength: "strong"});
    expect(sum(strong)).toBeGreaterThan(sum(standard));
    expect(skillCount(strong)).toBeGreaterThanOrEqual(skillCount(standard));
  });

  it("uses distance-aware stamina targets and legal current-era stat caps", () => {
    expect(opponentStatTarget(sprint).stamina).toBeLessThan(opponentStatTarget(medium).stamina);
    expect(opponentStatTarget(medium).stamina).toBeLessThan(opponentStatTarget(long).stamina);
    const groups = [sprint, medium, long].map(track => generateOpponents({...options, track}));
    const stamina = (runners: RunnerBuild[]) => runners.reduce((total, runner) => total + runner.stats.stamina, 0);
    expect(stamina(groups[0])).toBeLessThan(stamina(groups[1]));
    expect(stamina(groups[1])).toBeLessThan(stamina(groups[2]));
    for (const track of [sprint, medium, dirt, long]) {
      const runners = generateOpponents({...options, track, strength: "strong"});
      expect(runners).toHaveLength(Math.min(options.count, track.laneCount ?? 18));
      for (const runner of runners) {
        expect(Object.values(runner.stats).every(Number.isInteger)).toBe(true);
        expect(runner.stats.speed).toBeLessThanOrEqual(1500);
        expect(runner.stats.stamina).toBeLessThanOrEqual(1400);
        expect(runner.stats.power).toBeLessThanOrEqual(1500);
        expect(runner.stats.guts).toBeLessThanOrEqual(1300);
        expect(runner.stats.wit).toBeLessThanOrEqual(1300);
        expect(["A", "S"]).toContain(runner.aptitudes.surface[track.surface]);
        expect(["A", "S"]).toContain(runner.aptitudes.distance[track.distanceCategory]);
        expect(["A", "S"]).toContain(runner.aptitudes.strategy[runner.strategy]);
      }
    }
  });

  it("does not duplicate an existing card unless needed, preserves inputs, and handles narrow dirt fields", () => {
    const selected = generateOpponents(options).slice(0, 3);
    const before = JSON.stringify(selected);
    const field = generateOpponents({...options, selectedRunners: selected});
    expect(field.every(runner => selected.every(existing => existing.cardId !== runner.cardId && existing.id !== runner.id))).toBe(true);
    expect(JSON.stringify(selected)).toBe(before);
    const dirtSprint = catalog.tracks.find(track => track.surface === "dirt" && track.distanceCategory === "sprint")!;
    const large = generateOpponents({...options, track: dirtSprint, count: 18});
    expect(large).toHaveLength(Math.min(18, dirtSprint.laneCount ?? 18));
    expect(new Set(large.map(runner => runner.id)).size).toBe(large.length);
    expect(generateOpponents({...options, count: -2})).toEqual([]);
    expect(generateOpponents({...options, count: 0})).toEqual([]);
    expect(generateOpponents({...options, count: NaN})).toEqual([]);
  });

  it("uses real released cards, modeled compatible skills, prerequisites, and no owner-unique or negative duplicates", () => {
    for (const track of [sprint, medium, dirt, long]) {
      for (const runner of generateOpponents({...options, track, strength: "strong"})) {
        const card = characterTemplates.find(card => card.cardId === runner.cardId)!;
        expect(card).toBeTruthy();
        expect(runner.uniqueSkillId).toBe(card.uniqueSkillId);
        expect(new Set(runner.skillIds).size).toBe(runner.skillIds.length);
        for (const id of runner.skillIds) {
          const skill = skillMap.get(id)!;
          const option = globalSkillOptions.find(candidate => candidate.id === id);
          expect(skill.availability.globalReleased).toBe(true);
          expect(defaultRaceEngine.canModelGlobalSkill(skill)).toBe(true);
          expect(skill.name).not.toContain("×");
          expect(id).not.toBe(runner.uniqueSkillId);
          expect(id).not.toBe(card.inheritedUniqueSkillId);
          expect(skill.rarity).not.toBe("evolved");
          expect((option?.prerequisiteIds ?? []).every(prereq => runner.skillIds.includes(prereq))).toBe(true);
          if (skill.rarity === "rare") expect([...card.innateSkillIds, ...card.awakeningSkillIds]).toContain(id);
        }
        const active = resolveActiveSkillIds(runner.skillIds, globalSkillOptions);
        const names = active.map(id => skillMap.get(id)!.name.replace(/\s*[○◎×]$/, ""));
        expect(new Set(names).size).toBe(names.length);
        expect(active.length).toBeGreaterThanOrEqual(7);
        expect(active.length).toBeLessThanOrEqual(17);
      }
    }
  });

  it("supports the three-recovery Festive Miracle owner trigger when that card is generated", () => {
    const candidates = Array.from({length: 10}, (_, index) => generateOpponents({...options, seed: "festive-" + index, count: 18})).flat();
    const festive = candidates.filter(runner => runner.uniqueSkillId === "gt-110061");
    expect(festive.length).toBeGreaterThan(0);
    for (const runner of festive) {
      const active = resolveActiveSkillIds(runner.skillIds, globalSkillOptions);
      expect(active).toContain("gt-201571");
      const heals = active.filter(id => skillMap.get(id)!.conditionGroups.some(group => group.effects.some(effect => effect.type === 9 && effect.value > 0)));
      expect(heals.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("can run generated entries directly through the current race engine", () => {
    const runners = generateOpponents(options);
    const result = defaultRaceEngine.simulateRace({seed: "test", trackId: medium.id, groundCondition: "firm", weather: "sunny", season: "spring", runners}, catalog);
    expect(result.placements).toHaveLength(runners.length);
    expect(result.placements.every(place => Number.isFinite(place.finishTime) && place.finishTime > 0)).toBe(true);
    expect(result.skillEvents.length).toBeGreaterThan(0);
  });
});
