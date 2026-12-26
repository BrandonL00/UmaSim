import { describe, expect, it } from "vitest";
import { globalSkills } from "../data/skills";
import { catalog } from "../data/catalog";
import { defaultRaceEngine, getRaceEngine } from "../domain/race/engineRegistry";
import { buildGlobalSkillCoverageReport, buildEquippedCoverage, classifySkillCoverage } from "../validation/globalSkillCoverage";

describe("Global skill coverage report", () => {
  it("accounts for every imported and inherited variant with disjoint status categories", () => {
    const report = buildGlobalSkillCoverageReport(globalSkills);
    expect(report.skillCount).toBe(globalSkills.length);
    expect(report.allVariants.skillCount).toBe(new Set(globalSkills.flatMap(skill => [skill.id, ...(skill.geneVersion ? [skill.geneVersion.id] : [])])).size);
    for (const group of [report, report.allVariants, report.uniqueSkills.owner, report.uniqueSkills.inherited]) {
      expect(group.fullyModeledSkillCount + group.partiallyModeledSkillCount + group.unsupportedSkillCount).toBe(group.skillCount);
      expect(group.modeledSkillCount).toBe(group.fullyModeledSkillCount + group.partiallyModeledSkillCount);
      expect(group.unsupportedSkills).toHaveLength(group.unsupportedSkillCount);
      expect(group.partialSkills).toHaveLength(group.partiallyModeledSkillCount);
    }
  });

  it("preserves the V3 Sunny Breeze coverage baseline", () => {
    const report = buildGlobalSkillCoverageReport(globalSkills, getRaceEngine("v3"));
    const knownGap = {
      name: "Sunny Breeze",
      report: { modeled: false, unsupportedConditionTokens: ["order_rate_out20_continue==1"], unsupportedEffectTypes: [] },
    };
    expect(report.uniqueSkills.owner.unsupportedSkills).toEqual([{ id: "100781", ...knownGap }]);
    expect(report.uniqueSkills.inherited.unsupportedSkills).toEqual([{ id: "900781", ...knownGap }]);
    expect(report.allVariants.skillCount).toBe(956);
    expect(report.allVariants.unsupportedSkillCount).toBe(51);
  });

  it("never counts a partly interpreted skill as complete", () => {
    expect(classifySkillCoverage({modeled:true, unsupportedConditionTokens:["missing"], unsupportedEffectTypes:[]})).toBe("partial");
    expect(classifySkillCoverage({modeled:true, unsupportedConditionTokens:[], unsupportedEffectTypes:[8]})).toBe("partial");
    expect(classifySkillCoverage({modeled:false, unsupportedConditionTokens:[], unsupportedEffectTypes:[]})).toBe("unsupported");
    expect(classifySkillCoverage({modeled:true, unsupportedConditionTokens:[], unsupportedEffectTypes:[]})).toBe("implemented");
    const before = buildGlobalSkillCoverageReport(globalSkills, getRaceEngine("v3"));
    const now = buildGlobalSkillCoverageReport(globalSkills, defaultRaceEngine);
    expect(now.allVariants.fullyModeledSkillCount).toBeGreaterThanOrEqual(before.allVariants.fullyModeledSkillCount);
  });

  it("counts active ranks / inherited uniques / each entry and includes retained unknown names", () => {
    const runner = { ...catalog.runners[0]!, uniqueSkillId: "gt-100781", skillIds: ["gt-201251","gt-201252","gt-900781"], unmappedSkillNames: ["Unknown skill"] };
    const report = buildEquippedCoverage([runner, { ...runner, id:"second" }], [], getRaceEngine("v3"));
    // Gold/double-circle replaces single-circle; owner and inherited Sunny
    // Breeze are separate source records, and unknown names remain visible.
    expect(report.equippedCount).toBe(8);
    expect(report.modeledCount).toBe(2);
    expect(report.partialCount).toBe(0);
    expect(report.ignoredSkills).toContain("Sunny Breeze");
    expect(report.ignoredSkills).toContain("Unknown skill");
  });
});
