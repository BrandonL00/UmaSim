import { describe, expect, it, vi } from "vitest";
import { catalog } from "../data/catalog";
import { generateOpponents, opponentStatCaps } from "../data/generatedOpponents";
import { defaultRaceEngine, type RaceEngine } from "../domain/race/engineRegistry";
import type { RaceResult, RaceSetup } from "../domain/race/engines/v4/types";
import {
  defaultStatOptimizationConstraints,
  optimizeStats,
  projectStatBudget,
  statOptimizationKeys,
  statOptimizationMaxRaces,
  statTotal,
  type StatOptimizationProgress,
} from "../domain/race/statOptimizer";
import type { StatBlock } from "../domain/uma/types";

const track = catalog.tracks.find(t => t.id === "gt-10504")!;
const personal = {
  ...catalog.runners[0]!, id: "optimizer-personal",
  stats: { speed: 900, stamina: 650, power: 850, guts: 700, wit: 650 },
  skillIds: [], mood: "normal" as const, gateBlock: 3, popularityRank: 2, teamId: "team-1",
};
const generated = generateOpponents({ track, count: 3, seed: "optimizer-fixed", strength: "matched", selectedRunners: [personal] });
const setup: RaceSetup = {
  seed: "actual-race-seed", trackId: track.id, groundCondition: "firm", weather: "sunny", season: "spring",
  grade: 100, teams: [{ id: "team-1", name: "My team", color: "#ffffff" }],
  runners: [personal, ...generated],
};
const budget = statTotal(personal.stats);
const request = { runnerId: personal.id, budget, objective: "time" as const, searchCandidates: 12, searchRaces: 2, holdoutRaces: 4 };
const yieldImmediately = async () => {};

/** Training favors speed; a hostile independent population favors its opposite.
 * It is not race evidence; it tests that holdout cannot change the selected candidate. */
function fakeRace(input: RaceSetup, reverseHoldout = false): RaceResult {
  const placements = input.runners.map(r => ({
    runnerId: r.id, runnerName: r.name, place: 0,
    finishTime: r.id === personal.id
      ? 100 + (reverseHoldout && input.seed.startsWith("stat-holdout::") ? 1 : -1) * r.stats.speed / 100
      : 93,
  })).sort((a,b) => a.finishTime-b.finishTime)
    .map((p,i) => ({ ...p, place:i+1 }));
  return { seed: input.seed, tickSeconds: input.tickSeconds ?? .5, placements, skillEvents: [], timeline: [], warnings: [], runners: [] };
}

describe("stat planning bounds and equal-budget reference", () => {
  it("preserves the original exactly when feasible", () => {
    const bounds = defaultStatOptimizationConstraints(personal.stats);
    expect(projectStatBudget(personal.stats, budget, bounds)).toEqual(personal.stats);
  });
  it("projects changed budget with exact integer sum, caps, locks and custom bounds", () => {
    const bounds = defaultStatOptimizationConstraints(personal.stats, {
      speed: { max: 1000 }, stamina: { min: 800 }, power: { locked: true },
    });
    for (const nextBudget of [4800, 5000, 4200]) {
      const stats = projectStatBudget(personal.stats, nextBudget, bounds);
      expect(statTotal(stats)).toBe(nextBudget);
      expect(stats.power).toBe(personal.stats.power);
      expect(stats.stamina).toBeGreaterThanOrEqual(800);
      expect(stats.speed).toBeLessThanOrEqual(1000);
      for (const key of statOptimizationKeys) {
        expect(Number.isInteger(stats[key])).toBe(true);
        expect(stats[key]).toBeGreaterThanOrEqual(bounds[key].min);
        expect(stats[key]).toBeLessThanOrEqual(bounds[key].max);
        expect(stats[key]).toBeLessThanOrEqual(opponentStatCaps[key]);
      }
    }
    const min = statOptimizationKeys.reduce((sum,k) => sum+bounds[k].min,0);
    const max = statOptimizationKeys.reduce((sum,k) => sum+bounds[k].max,0);
    expect(statTotal(projectStatBudget(personal.stats,min,bounds))).toBe(min);
    expect(statTotal(projectStatBudget(personal.stats,max,bounds))).toBe(max);
    expect(() => projectStatBudget(personal.stats,min-1,bounds)).toThrow(/budget/);
    expect(() => projectStatBudget(personal.stats,max+1,bounds)).toThrow(/budget/);
    expect(() => projectStatBudget(personal.stats,min+.5,bounds)).toThrow(/integer/);
  });
  it("retains known displayed stats above base scenario caps without extrapolating", () => {
    const inherited = {...personal.stats, speed: 1570 };
    const bounds = defaultStatOptimizationConstraints(inherited);
    expect(bounds.speed.max).toBe(1570);
    expect(projectStatBudget(inherited,statTotal(inherited),bounds)).toEqual(inherited);
    expect(() => defaultStatOptimizationConstraints(inherited,{speed:{max:1571}})).toThrow();
  });
  it("rejects invalid ranges, locked out-of-range stats and caps", () => {
    expect(() => defaultStatOptimizationConstraints(personal.stats,{ speed:{min:1200,max:1000} })).toThrow();
    expect(() => defaultStatOptimizationConstraints(personal.stats,{ stamina:{max:500,locked:true} })).toThrow();
    expect(() => defaultStatOptimizationConstraints(personal.stats,{ speed:{max:1800} })).toThrow();
    expect(() => defaultStatOptimizationConstraints(personal.stats,{ speed:{min:2.1} })).toThrow();
  });
});

describe("bounded paired stat optimizer", () => {
  it("uses fixed field, common search and holdout seeds, exact budget and constraints; leaves input untouched", async () => {
    const calls: RaceSetup[] = [];
    const engine = { ...defaultRaceEngine, simulateRace: vi.fn((input: RaceSetup) => {
      calls.push(structuredClone(input)); return fakeRace(input);
    }) } as RaceEngine;
    const original = structuredClone(setup);
    const constraints = { power: { locked: true }, stamina: { min: 700 }, speed: { max: 1100 } };
    const chosen = { ...request, budget: budget + 400, bounds: constraints };
    const eventLog: StatOptimizationProgress[] = [];
    const result = await optimizeStats({ ...setup, tickSeconds: .25 }, catalog, chosen, { engine, yieldBetweenRaces: yieldImmediately, onProgress: p => eventLog.push(p) });
    expect(setup).toEqual(original);
    expect(result.baseline.projected).toBe(true);
    expect(result.originalStats).toEqual(personal.stats);
    expect(result.candidate.deltaFromOriginal.speed).toBe(result.candidate.stats.speed-personal.stats.speed);
    expect(result.comparison.improved).toBe(true);
    expect(result.candidate.metrics.averageFinishTime).toBeLessThan(result.baseline.metrics.averageFinishTime);
    expect(result.search.totalRaces).toBe(calls.length);
    expect(calls.length).toBeLessThanOrEqual(statOptimizationMaxRaces(chosen));
    const holdoutStart = calls.findIndex(call => call.seed.startsWith("stat-holdout::"));
    expect(holdoutStart).toBe(result.search.evaluated * chosen.searchRaces);
    const seeds = result.search.trainingSeeds;
    const holdout = result.search.holdoutSeeds;
    expect(new Set([...seeds,...holdout]).size).toBe(seeds.length+holdout.length);
    for (let i = 0; i < holdoutStart; i += seeds.length) expect(calls.slice(i,i+seeds.length).map(c => c.seed)).toEqual(seeds);
    expect(calls.slice(holdoutStart,holdoutStart+holdout.length).map(c=>c.seed)).toEqual(holdout);
    expect(calls.slice(holdoutStart+holdout.length).map(c=>c.seed)).toEqual(holdout);
    for (const call of calls) {
      const r = call.runners.find(runner => runner.id === personal.id)!;
      const { stats, ...metadata } = r;
      const { stats: _stats, ...expectedMetadata } = personal;
      expect(metadata).toEqual(expectedMetadata);
      expect(call.runners.slice(1)).toEqual(generated);
      expect(call.grade).toBe(100);
      expect(call.teams).toEqual(setup.teams);
      expect(call.seed).not.toBe(setup.seed);
      expect(call.tickSeconds).toBe(call.seed.startsWith("stat-holdout::") ? .25 : .5);
      expect(statTotal(stats)).toBe(chosen.budget);
      expect(stats.power).toBe(personal.stats.power);
      expect(stats.stamina).toBeGreaterThanOrEqual(700);
      expect(stats.speed).toBeLessThanOrEqual(1100);
    }
    expect(eventLog.at(-1)?.completed).toBe(calls.length);
    expect(eventLog.some(p=>p.phase==="holdout")).toBe(true);
    expect(eventLog.every((p,i)=>i===0||p.completed>=eventLog[i-1].completed)).toBe(true);
  });
  it("commits to same training-selected finalist even when independent holdout reverses its advantage", async () => {
    const run = (reverseHoldout: boolean) => optimizeStats(setup,catalog,request,{
      engine: { ...defaultRaceEngine,simulateRace: (input: RaceSetup) => fakeRace(input,reverseHoldout) },
      yieldBetweenRaces: yieldImmediately,
    });
    const favorable = await run(false);
    const hostile = await run(true);
    expect(favorable.candidate.stats).toEqual(hostile.candidate.stats);
    expect(favorable.comparison.improved).toBe(true);
    expect(hostile.comparison.improved).toBe(false);
    expect(hostile.comparison.secondsSaved).toBeLessThan(0);
    expect(favorable.search.trainingSeeds).toEqual(hostile.search.trainingSeeds);
    expect(await run(false)).toEqual(favorable);
  });
  it("handles a fully locked build without unnecessary finalist races", async () => {
    const bounds = Object.fromEntries(statOptimizationKeys.map(k=>[k,{locked:true}]));
    const result = await optimizeStats(setup,catalog,{...request,bounds},{
      engine:{...defaultRaceEngine,simulateRace: (input: RaceSetup) => fakeRace(input)},yieldBetweenRaces: yieldImmediately,
    });
    expect(result.search.evaluated).toBe(1);
    expect(result.search.totalRaces).toBe(request.searchRaces+request.holdoutRaces);
    expect(result.candidate.stats).toEqual(personal.stats);
    expect(result.comparison.improved).toBe(false);
    expect(result.comparison.winDeltaPp).toBe(0);
  });
  it("cancels promptly, rejects invalid entrant and budgets before simulations", async () => {
    const controller = new AbortController();
    const simulateRace = vi.fn((input: RaceSetup) => fakeRace(input));
    const engine = { ...defaultRaceEngine, simulateRace } as RaceEngine;
    await expect(optimizeStats(setup,catalog,request,{engine,signal:controller.signal,
      onProgress:p=>{ if (p.completed===1) controller.abort(); },yieldBetweenRaces:yieldImmediately
    })).rejects.toMatchObject({name:"AbortError"});
    expect(simulateRace).toHaveBeenCalledTimes(1);
    simulateRace.mockClear();
    await expect(optimizeStats(setup,catalog,{...request,budget:9000},{engine})).rejects.toThrow(/budget/);
    await expect(optimizeStats(setup,catalog,{...request,runnerId:generated[0].id},{engine})).rejects.toThrow(/personal/);
    await expect(optimizeStats(setup,catalog,{...request,searchCandidates:33},{engine})).rejects.toThrow(/Search candidates/);
    await expect(optimizeStats(setup,catalog,{...request,holdoutRaces:1},{engine})).rejects.toThrow(/Holdout races/);
    expect(simulateRace).not.toHaveBeenCalled();
  });
  it("runs the default V4 engine on a fixed materialized field and reports genuine held-out metrics", async () => {
    const quick = { ...request, searchCandidates: 5, holdoutRaces: 4 };
    const result = await optimizeStats(setup,catalog,quick,{yieldBetweenRaces:yieldImmediately});
    expect(result.engineId).toBe("v4");
    expect(result.setup).toEqual(setup);
    expect(statTotal(result.baseline.stats)).toBe(budget);
    expect(statTotal(result.candidate.stats)).toBe(budget);
    expect(result.comparison.samples).toBe(4);
    const outcomes = (stats: StatBlock) => result.search.holdoutSeeds.map(seed => defaultRaceEngine.simulateRace({
      ...setup, seed, runners: setup.runners.map(r=>r.id===personal.id?{...r,stats}:r),
    },catalog).placements.find(p=>p.runnerId===personal.id)!);
    for(const field of [result.baseline,result.candidate]) {
      const actual=outcomes(field.stats);
      expect(field.metrics.winRate).toBe(actual.filter(p=>p.place===1).length/actual.length*100);
      expect(field.metrics.averagePlace).toBe(actual.reduce((sum,p)=>sum+p.place,0)/actual.length);
      expect(field.metrics.averageFinishTime).toBe(actual.reduce((sum,p)=>sum+p.finishTime,0)/actual.length);
    }
  },30000);
});
