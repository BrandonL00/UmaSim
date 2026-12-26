import { createGlobalSkillEngineMap, globalSkillOptions, inheritedUniqueSkillOptions, unmodeledSourceSkillOptions } from "../../data/skills";
import { resolveActiveSkillIds, type SelectableSkill } from "../skills/selection";
import { defaultRaceEngine, type BatchCatalog, type RaceEngine } from "./engineRegistry";
import type { RaceBatchResult } from "./engines/v1/simulateRaceBatch";
import { createV4GlobalSkillEngineMap } from "./engines/v4/skillMetadata";
import { pairedWinInterval, winEvidence } from "./pairedUncertainty";
import type { RaceSetup } from "./engines/v1/types";

export type SkillImpactRow = {
  skillId: string;
  skillName: string;
  activationRate: number;
  winRateWith: number;
  winRateWithout: number;
  winImpactPp: number;
  winIntervalPp: [number, number];
  winEvidence: ReturnType<typeof winEvidence>;
  partial: boolean;
  sourceOnly: boolean;
  secondsSaved: number;
  placesGained: number;
  winsGained: number;
  winsLost: number;
  samples: number;
};

export type SkillImpactResult = {
  runnerId: string;
  runnerName: string;
  setup: RaceSetup;
  seeds: string[];
  engineId: RaceEngine["id"];
  baselineWinRate: number;
  rows: SkillImpactRow[];
  excluded: Array<{skillId: string; skillName: string}>;
  unmapped: string[];
};

export type SkillImpactProgress = {
  completed: number;
  total: number;
  skillName: string;
};

export function removeActiveSkill(
  setup: RaceSetup,
  runnerId: string,
  skillId: string,
  selectionSkills: SelectableSkill[],
): RaceSetup {
  const runner = setup.runners.find(candidate => candidate.id === runnerId);
  if (!runner) throw new Error("Unknown race entrant.");
  const active = resolveActiveSkillIds([runner.uniqueSkillId, ...runner.skillIds], selectionSkills);
  if (!active.includes(skillId)) throw new Error("The requested skill is not active.");
  // Keep the original effective skill set, excluding exactly the tested skill.
  // In particular, removing a gold/double-circle skill must not silently
  // re-enable its inactive prerequisite. Owner uniques are stored separately.
  const uniqueSkillId = runner.uniqueSkillId !== skillId && active.includes(runner.uniqueSkillId)
    ? runner.uniqueSkillId : "";
  const variant = {
    ...runner,
    uniqueSkillId,
    skillIds: active.filter(id => id && id !== skillId && id !== uniqueSkillId),
  };
  return { ...setup, runners: setup.runners.map(candidate => candidate.id === runnerId ? variant : candidate) };
}

export function getImpactSkillInventory(batch: RaceBatchResult, catalog: BatchCatalog, runnerId: string) {
  const runner = batch.setup.runners.find(candidate => candidate.id === runnerId);
  const summary = batch.runners.find(candidate => candidate.runnerId === runnerId);
  const active = (summary?.skills ?? []).filter((skill, index, all) => all.findIndex(candidate => candidate.skillId === skill.skillId) === index);
  const excluded = active.filter(skill => !skill.modeled).map(({ skillId, skillName }) => ({ skillId, skillName }));
  if (runner) {
    const names = new Map([...globalSkillOptions, ...inheritedUniqueSkillOptions, ...unmodeledSourceSkillOptions].map(skill => [skill.id, skill.name]));
    const equipped = new Set(resolveActiveSkillIds([runner.uniqueSkillId, ...runner.skillIds], [...catalog.skills, ...globalSkillOptions, ...unmodeledSourceSkillOptions]).filter(Boolean));
    for (const id of equipped) {
      if (!active.some(skill => skill.skillId === id)) excluded.push({ skillId: id, skillName: names.get(id) ?? id });
    }
  }
  return { modeled: active.filter(skill => skill.modeled), excluded, unmapped: runner?.unmappedSkillNames ?? [] };
}

export async function analyzeSkillImpact(
  batch: RaceBatchResult,
  catalog: BatchCatalog,
  runnerId: string,
  sampleCount: number,
  options: {
    engine?: RaceEngine;
    skillId?: string;
    signal?: AbortSignal;
    onProgress?: (progress: SkillImpactProgress) => void;
  } = {},
): Promise<SkillImpactResult> {
  const engine = options.engine ?? defaultRaceEngine;
  const runner = batch.setup.runners.find(candidate => candidate.id === runnerId);
  const summary = batch.runners.find(candidate => candidate.runnerId === runnerId);
  if (!runner || !summary) throw new Error("Choose an entrant from the completed batch.");
  if (!Number.isInteger(sampleCount) || sampleCount < 1 || sampleCount > batch.runs.length) {
    throw new Error("Invalid race sample count.");
  }
  const runs = batch.runs.slice(0, sampleCount);
  const baseline = runs.map(run => {
    const placement = run.placements.find(candidate => candidate.runnerId === runnerId);
    if (!placement) throw new Error("The baseline is missing an entrant result.");
    return { run, placement };
  });
  const inventory = getImpactSkillInventory(batch, catalog, runnerId);
  const skills = inventory.modeled.filter(skill => !options.skillId || skill.skillId === options.skillId);
  if (!skills.length) throw new Error("No modeled skills to measure.");
  const total = skills.length * sampleCount;
  const selectionSkills = [...catalog.skills, ...globalSkillOptions, ...unmodeledSourceSkillOptions];
  const rows: SkillImpactRow[] = [];
  const globalSkills = engine.id === "v4" ? createV4GlobalSkillEngineMap() : createGlobalSkillEngineMap();
  const baselineWins = baseline.filter(({ placement }) => placement.place === 1).length;
  const baselineWinRate = baselineWins / sampleCount * 100;
  let completed = 0;
  let lastYield = performance.now();
  const checkAbort = () => { if (options.signal?.aborted) throw new DOMException("Analysis cancelled.", "AbortError"); };
  checkAbort();
  for (const skill of skills) {
    const variant = removeActiveSkill(batch.setup, runnerId, skill.skillId, selectionSkills);
    let withoutWins = 0;
    let winsGained = 0;
    let winsLost = 0;
    let timeSaved = 0;
    let placesGained = 0;
    let activations = 0;
    options.onProgress?.({ completed, total, skillName: skill.skillName });
    for (const { run, placement } of baseline) {
      checkAbort();
      const race = engine.simulateRace({ ...variant, seed: run.seed }, catalog);
      const other = race.placements.find(candidate => candidate.runnerId === runnerId);
      if (!other) throw new Error("The counterfactual is missing an entrant result.");
      const withWin = placement.place === 1;
      const withoutWin = other.place === 1;
      withoutWins += Number(withoutWin);
      winsGained += Number(withWin && !withoutWin);
      winsLost += Number(!withWin && withoutWin);
      timeSaved += other.finishTime - placement.finishTime;
      placesGained += other.place - placement.place;
      activations += Number(run.skillEvents.some(event => event.runnerId === runnerId && event.skillId === skill.skillId));
      completed++;
      // Retain only aggregates; no counterfactual timelines are accumulated.
      if (performance.now() - lastYield >= 25 || completed === total) {
        options.onProgress?.({ completed, total, skillName: skill.skillName });
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        checkAbort();
        lastYield = performance.now();
      }
    }
    const winIntervalPp = pairedWinInterval(winsGained, winsLost, sampleCount);
    const globalSkill = globalSkills.get(skill.skillId);
    const modeling = globalSkill ? engine.getGlobalSkillModelingReport(globalSkill) : null;
    rows.push({
      skillId: skill.skillId,
      skillName: skill.skillName,
      activationRate: activations / sampleCount * 100,
      winRateWith: baselineWinRate,
      winRateWithout: withoutWins / sampleCount * 100,
      winImpactPp: (winsGained - winsLost) / sampleCount * 100,
      winIntervalPp,
      winEvidence: winEvidence(winIntervalPp),
      partial: Boolean(modeling && (("partial" in modeling && modeling.partial === true) || modeling.unsupportedConditionTokens.length || modeling.unsupportedEffectTypes.length)),
      sourceOnly: Boolean(globalSkill && !globalSkill.availability.globalReleased),
      secondsSaved: timeSaved / sampleCount,
      placesGained: placesGained / sampleCount,
      winsGained,
      winsLost,
      samples: sampleCount,
    });
  }
  rows.sort((a, b) => b.winImpactPp - a.winImpactPp || b.secondsSaved - a.secondsSaved || a.skillName.localeCompare(b.skillName));
  return {
    runnerId,
    runnerName: runner.name,
    setup: batch.setup,
    seeds: runs.map(run => run.seed),
    engineId: engine.id,
    baselineWinRate,
    rows,
    excluded: inventory.excluded,
    unmapped: inventory.unmapped,
  };
}
