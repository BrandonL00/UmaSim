import { describe, expect, it, vi } from "vitest";
import { catalog } from "../data/catalog";
import { globalSkillOptions, unmodeledSourceSkillOptions } from "../data/skills";
import { defaultRaceEngine, getRaceEngine } from "../domain/race/engineRegistry";
import type { RaceSetup } from "../domain/race/engines/v1/types";
import { analyzeSkillImpact, getImpactSkillInventory, removeActiveSkill } from "../domain/race/skillImpact";
import { resolveActiveSkillIds } from "../domain/skills/selection";
import type { Skill } from "../domain/skills/types";

const engine = defaultRaceEngine;
const fixtureSkills: Skill[] = [
  { id: "qa-white", name: "QA White", rarity: "normal", tags: [], alternatives: [{ condition: { phase: "middle" }, durationSeconds: 5, effects: [{ kind: "speed", amount: 0.1 }] }] },
  { id: "qa-gold", name: "QA Gold", rarity: "rare", tags: [], prerequisiteSkillIds: ["qa-white"], supersedesSkillIds: ["qa-white"], alternatives: [{ condition: { phase: "middle" }, durationSeconds: 10, effects: [{ kind: "speed", amount: 0.9 }] }] },
  { id: "qa-unique", name: "QA Unique", rarity: "unique", tags: [], alternatives: [{ condition: { phase: "late" }, durationSeconds: 8, effects: [{ kind: "speed", amount: 0.6 }] }] },
];
const testCatalog = { ...catalog, skills: fixtureSkills };
const runner = { ...catalog.runners[0]!, uniqueSkillId: "qa-unique", skillIds: ["qa-white", "qa-gold"], unmappedSkillNames: ["Unmapped Test"], gateBlock: 2, popularityRank: 1, teamId: "team-1" };
const setup: RaceSetup = {
  seed: "impact-test",
  trackId: catalog.tracks[0]!.id,
  weather: "sunny",
  groundCondition: "firm",
  season: "winter",
  runners: [runner, { ...catalog.runners[1]!, uniqueSkillId: "", skillIds: [] }],
};

describe("skill impact", () => {
  it("removes a higher rank without restoring its inactive prerequisite and keeps entry metadata", () => {
    const variant = removeActiveSkill(setup, runner.id, "qa-gold", fixtureSkills);
    expect(variant.runners[0]).toEqual({ ...runner, skillIds: [] });
    expect(resolveActiveSkillIds([variant.runners[0]!.uniqueSkillId, ...variant.runners[0]!.skillIds], fixtureSkills)).toEqual(["qa-unique"]);
    expect(variant.runners[1]).toBe(setup.runners[1]);
    expect({ ...variant, runners: setup.runners }).toEqual(setup);
    expect(runner.skillIds).toEqual(["qa-white", "qa-gold"]);
    expect(() => removeActiveSkill(setup, runner.id, "qa-white", fixtureSkills)).toThrow("not active");
  });

  it("actually removes the owner unique while preserving other active skills", () => {
    const variant = removeActiveSkill(setup, runner.id, "qa-unique", fixtureSkills);
    expect(variant.runners[0]).toMatchObject({uniqueSkillId: "", uniqueSkillLevel: runner.uniqueSkillLevel, skillIds: ["qa-gold"]});
    expect(engine.simulateRace(variant, testCatalog, { debugSkills: true }).skillDebug?.filter(entry => entry.runnerId === runner.id).map(entry => entry.skillId)).toEqual(["qa-gold"]);
  });

  it("reuses the exact baseline seed order and computes signed paired results independently", async () => {
    const batch = engine.simulateRaceBatch(setup, testCatalog, 8);
    const original = structuredClone(batch);
    const simulate = vi.fn(engine.simulateRace);
    const progress: number[] = [];
    const report = await analyzeSkillImpact(batch, testCatalog, runner.id, 6, {
      engine: { ...engine, simulateRace: simulate },
      onProgress: p => progress.push(p.completed),
    });
    expect(report.seeds).toEqual(batch.runs.slice(0, 6).map(run => run.seed));
    expect(report.rows.map(row => row.skillId).sort()).toEqual(["qa-gold", "qa-unique"]);
    expect(report.unmapped).toEqual(["Unmapped Test"]);
    expect(simulate).toHaveBeenCalledTimes(12);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(12);
    expect(progress).toEqual([...progress].sort((a,b)=>a-b));
    for (const row of report.rows) {
      const originalPlacements = batch.runs.slice(0, 6).map(run => run.placements.find(p => p.runnerId === runner.id)!);
      const alternative: RaceSetup = { ...setup, runners: [
        row.skillId === "qa-gold" ? { ...runner, skillIds: [] } : { ...runner, uniqueSkillId: "", skillIds: ["qa-gold"] },
        setup.runners[1]!,
      ] };
      const changedPlacements = report.seeds.map(seed => engine.simulateRace({ ...alternative, seed }, testCatalog).placements.find(p => p.runnerId === runner.id)!);
      expect(row.winImpactPp).toBeCloseTo(100 * (originalPlacements.filter(p=>p.place===1).length - changedPlacements.filter(p=>p.place===1).length) / 6);
      expect(row.secondsSaved).toBeCloseTo(changedPlacements.reduce((sum, p, i) => sum + p.finishTime - originalPlacements[i]!.finishTime, 0) / 6);
      expect(row.placesGained).toBeCloseTo(changedPlacements.reduce((sum, p, i) => sum + p.place - originalPlacements[i]!.place, 0) / 6);
      expect(row.winsGained - row.winsLost).toBeCloseTo(row.winImpactPp * 6 / 100);
    }
    expect(batch).toEqual(original);
    expect(await analyzeSkillImpact(batch, testCatalog, runner.id, 6)).toEqual(report);
  });

  it("uses a single selected skill and never ranks unsupported skills as zero impact", async () => {
    const batch = engine.simulateRaceBatch(setup, testCatalog, 4);
    const baseline = batch.runners.find(r => r.runnerId === runner.id)!;
    baseline.skills.push({ skillId: "unsupported", skillName: "Unsupported", modeled: false, activationCount: 0, activationRate: 0 });
    const simulate = vi.fn(engine.simulateRace);
    const result = await analyzeSkillImpact(batch, testCatalog, runner.id, 4, { engine: { ...engine, simulateRace: simulate }, skillId: "qa-gold" });
    expect(result.rows.map(row => row.skillId)).toEqual(["qa-gold"]);
    expect(result.excluded).toContainEqual({skillId: "unsupported", skillName: "Unsupported"});
    expect(simulate).toHaveBeenCalledTimes(4);
    await expect(analyzeSkillImpact(batch, testCatalog, runner.id, 4, {skillId: "unsupported"})).rejects.toThrow("No modeled skills");
  });

  it("exposes unmodeled source skills omitted from engine debug output", () => {
    const input = { ...setup, runners: [{ ...runner, skillIds: [...runner.skillIds, "gt-210012", "unknown-id"] }, setup.runners[1]!] };
    const batch = getRaceEngine("v3").simulateRaceBatch(input, testCatalog, 4);
    const report = getImpactSkillInventory(batch, testCatalog, runner.id);
    expect(report.excluded).toContainEqual({ skillId: "gt-210012", skillName: "Ignited Spirit SPD" });
    expect(report.excluded).toContainEqual({ skillId: "unknown-id", skillName: "unknown-id" });
    expect(report.modeled.map(skill => skill.skillId).sort()).toEqual(["qa-gold","qa-unique"]);
  });

  it("rejects invalid samples and cancels without producing a partial report", async () => {
    const batch = engine.simulateRaceBatch(setup, testCatalog, 4);
    await expect(analyzeSkillImpact(batch, testCatalog, runner.id, 5)).rejects.toThrow("Invalid");
    const controller = new AbortController();
    await expect(analyzeSkillImpact(batch, testCatalog, runner.id, 4, {
      signal: controller.signal,
      onProgress: () => controller.abort(),
    })).rejects.toMatchObject({name: "AbortError"});
  });

  it("checks real Global active skill ids against the exact engine resolver", async () => {
    const actual = {...setup, runners: catalog.runners.slice(0, 2)};
    const batch = engine.simulateRaceBatch(actual, catalog, 4);
    const r = actual.runners[0]!;
    const report = await analyzeSkillImpact(batch, catalog, r.id, 4);
    expect(report.rows.length).toBeGreaterThan(0);
    const active = resolveActiveSkillIds([r.uniqueSkillId, ...r.skillIds], [...globalSkillOptions, ...unmodeledSourceSkillOptions]);
    for (const row of report.rows) {
      const other = removeActiveSkill(actual, r.id, row.skillId, [...globalSkillOptions, ...unmodeledSourceSkillOptions]).runners[0]!;
      const variantActive = resolveActiveSkillIds([other.uniqueSkillId, ...other.skillIds], [...globalSkillOptions, ...unmodeledSourceSkillOptions]).filter(Boolean);
      expect(variantActive).toEqual(active.filter(id => id !== row.skillId));
    }
  });
});
