import { describe, expect, it } from "vitest";
import { globalSkills } from "../data/skills";
import { buildGlobalSkillCoverageReport } from "../validation/globalSkillCoverage";

describe("Global skill coverage report", () => {
  it("accounts for every imported skill and identifies unsupported language", () => {
    const report = buildGlobalSkillCoverageReport(globalSkills);

    expect(report.skillCount).toBe(globalSkills.length);
    expect(report.modeledSkillCount + report.unsupportedSkillCount).toBe(report.skillCount);
    expect(report.unsupportedConditionTokens.length + report.unsupportedEffectTypes.length).toBeGreaterThan(0);
    expect(report.uniqueSkills.owner.modeledSkillCount + report.uniqueSkills.owner.unsupportedSkillCount)
      .toBe(report.uniqueSkills.owner.skillCount);
    expect(report.uniqueSkills.inherited.modeledSkillCount + report.uniqueSkills.inherited.unsupportedSkillCount)
      .toBe(report.uniqueSkills.inherited.skillCount);
    // Keep this narrow: fail when a refresh introduces a different missing
    // unique mechanic. These two forms share the same unsupported condition.
    const knownGap = {
      name: "Sunny Breeze",
      report: {
        modeled: false,
        unsupportedConditionTokens: ["order_rate_out20_continue==1"],
        unsupportedEffectTypes: [],
      },
    };
    expect(report.uniqueSkills.owner.unsupportedSkills).toEqual([{ id: "100781", ...knownGap }]);
    expect(report.uniqueSkills.inherited.unsupportedSkills).toEqual([{ id: "900781", ...knownGap }]);
  });
});
