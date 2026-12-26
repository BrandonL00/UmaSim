import { createGlobalSkillEngineMap, globalSkillOptions, inheritedUniqueSkillOptions, unmodeledSourceSkillOptions, type GlobalSkill } from "../data/skills";
import { defaultRaceEngine, type RaceEngine } from "../domain/race/engineRegistry";
import type { GlobalSkillModelingReport } from "../domain/race/engines/v2/globalSkillModel";
import type { Skill } from "../domain/skills/types";
import { createV4GlobalSkillEngineMap } from "../domain/race/engines/v4/skillMetadata";
import { resolveActiveSkillIds } from "../domain/skills/selection";
import type { RunnerBuild } from "../domain/uma/types";

export type GlobalSkillCoverageRow = { value: string; count: number; modeledCount: number };
export type SkillCoverageStatus = "implemented" | "partial" | "unsupported";

export function classifySkillCoverage(report: GlobalSkillModelingReport): SkillCoverageStatus {
  if (!report.modeled) return "unsupported";
  return ("partial" in report && report.partial === true) || report.unsupportedConditionTokens.length || report.unsupportedEffectTypes.length ? "partial" : "implemented";
}

export type UnmodeledUniqueSkillRow = { id: string; name: string; report: GlobalSkillModelingReport };
export type UniqueSkillCoverage = {
  skillCount: number;
  modeledSkillCount: number; // At least one implementation, including partial.
  fullyModeledSkillCount: number;
  partiallyModeledSkillCount: number;
  unsupportedSkillCount: number;
  unsupportedSkills: UnmodeledUniqueSkillRow[];
  partialSkills: UnmodeledUniqueSkillRow[];
};
export type GlobalSkillCoverageReport = UniqueSkillCoverage & {
  unsupportedConditionTokens: GlobalSkillCoverageRow[];
  unsupportedEffectTypes: GlobalSkillCoverageRow[];
  uniqueSkills: { owner: UniqueSkillCoverage; inherited: UniqueSkillCoverage };
  allVariants: UniqueSkillCoverage;
};

/** Count complete, partial and unsupported source-language implementations
 * separately. "Implemented" describes interpreter coverage, not game parity.
 */
export function buildGlobalSkillCoverageReport(skills: readonly GlobalSkill[], engine: RaceEngine = defaultRaceEngine): GlobalSkillCoverageReport {
  const unsupportedConditionTokens = new Map<string, GlobalSkillCoverageRow>();
  const unsupportedEffectTypes = new Map<string, GlobalSkillCoverageRow>();
  const ownerUniqueSkills = skills.filter(skill => skill.rarity === "unique");
  const inheritedVariants = skills.flatMap(skill => skill.geneVersion ? [{
    ...skill,
    id: skill.geneVersion.id,
    name: skill.geneVersion.name,
    description: skill.geneVersion.description,
    rarity: skill.geneVersion.rarity,
    iconId: skill.geneVersion.iconId,
    cost: skill.geneVersion.cost,
    conditionGroups: skill.geneVersion.conditionGroups,
    geneVersion: null,
  } satisfies GlobalSkill] : []);
  // Alternate owner costumes can share the exact inherited skill ID.
  const inheritedUniqueSkills = [...new Map(inheritedVariants.map(skill => [skill.id, skill])).values()];
  const allVariants = [...new Map([...skills, ...inheritedUniqueSkills].map(skill => [skill.id, skill])).values()];

  for (const skill of allVariants) {
    const report = engine.getGlobalSkillModelingReport(skill);
    addValues(unsupportedConditionTokens, report.unsupportedConditionTokens, report.modeled);
    addValues(unsupportedEffectTypes, report.unsupportedEffectTypes.map(String), report.modeled);
  }

  return {
    ...summarizeCoverage(skills, engine),
    allVariants: summarizeCoverage(allVariants, engine),
    unsupportedConditionTokens: sortRows(unsupportedConditionTokens),
    unsupportedEffectTypes: sortRows(unsupportedEffectTypes),
    uniqueSkills: {
      owner: summarizeCoverage(ownerUniqueSkills, engine),
      inherited: summarizeCoverage(inheritedUniqueSkills, engine),
    },
  };
}

function summarizeCoverage(skills: readonly GlobalSkill[], engine: RaceEngine): UniqueSkillCoverage {
  const unsupportedSkills: UnmodeledUniqueSkillRow[] = [];
  const partialSkills: UnmodeledUniqueSkillRow[] = [];
  for (const skill of skills) {
    const report = engine.getGlobalSkillModelingReport(skill);
    const status = classifySkillCoverage(report);
    const row = { id: skill.id, name: skill.name, report };
    if (status === "unsupported") unsupportedSkills.push(row);
    if (status === "partial") partialSkills.push(row);
  }
  return {
    skillCount: skills.length,
    modeledSkillCount: skills.length - unsupportedSkills.length,
    fullyModeledSkillCount: skills.length - unsupportedSkills.length - partialSkills.length,
    partiallyModeledSkillCount: partialSkills.length,
    unsupportedSkillCount: unsupportedSkills.length,
    unsupportedSkills,
    partialSkills,
  };
}

export type EquippedCoverage = {
  equippedCount: number;
  modeledCount: number; // Complete implementation only.
  partialCount: number;
  ignoredSkills: string[];
  partialSkills: string[];
};

/** Evaluate exactly the active ranks per race entrant, including inherited
 * uniques and explicitly retained unmapped/scenario skills. Counts are
 * equipped instances; warning lists deduplicate display names.
 */
export function buildEquippedCoverage(runners: readonly RunnerBuild[], fixtures: readonly Skill[], engine: RaceEngine = defaultRaceEngine): EquippedCoverage {
  const global = engine.id === "v4" ? createV4GlobalSkillEngineMap() : createGlobalSkillEngineMap();
  const fixtureIds = new Set(fixtures.map(skill => skill.id));
  const selection = [...fixtures, ...globalSkillOptions, ...unmodeledSourceSkillOptions];
  const names = new Map([...globalSkillOptions, ...inheritedUniqueSkillOptions, ...unmodeledSourceSkillOptions].map(skill => [skill.id, skill.name]));
  const ignored = new Set<string>();
  const partial = new Set<string>();
  let equippedCount = 0;
  let modeledCount = 0;
  let partialCount = 0;
  for (const runner of runners) {
    const active = [...new Set(resolveActiveSkillIds([runner.uniqueSkillId, ...runner.skillIds], selection).filter(Boolean))];
    for (const id of active) {
      equippedCount++;
      const skill = global.get(id);
      const status = fixtureIds.has(id) ? "implemented" : skill ? classifySkillCoverage(engine.getGlobalSkillModelingReport(skill)) : "unsupported";
      if (status === "implemented") modeledCount++;
      else if (status === "partial") { partialCount++; partial.add(names.get(id) ?? id); }
      else ignored.add(names.get(id) ?? id);
    }
    for (const name of new Set(runner.unmappedSkillNames ?? [])) {
      equippedCount++;
      ignored.add(name);
    }
  }
  return { equippedCount, modeledCount, partialCount, ignoredSkills: [...ignored], partialSkills: [...partial] };
}

function addValues(rows: Map<string, GlobalSkillCoverageRow>, values: string[], modeled: boolean) {
  for (const value of values) {
    const current = rows.get(value) ?? { value, count: 0, modeledCount: 0 };
    current.count++;
    current.modeledCount += Number(modeled);
    rows.set(value, current);
  }
}
function sortRows(rows: Map<string, GlobalSkillCoverageRow>) {
  return [...rows.values()].sort((left, right) => right.count - left.count || left.value.localeCompare(right.value));
}
