// Reproducible distinct-ID audit; implementation coverage is not game accuracy.
import { createServer } from "vite";
const vite = await createServer({configFile:false,logLevel:"error",server:{middlewareMode:true},appType:"custom"});
try {
  const {globalSkills} = await vite.ssrLoadModule("/src/data/skills.ts");
  const {getRaceEngine} = await vite.ssrLoadModule("/src/domain/race/engineRegistry.ts");
  const {buildGlobalSkillCoverageReport} = await vite.ssrLoadModule("/src/validation/globalSkillCoverage.ts");
  for (const version of ["v3","v4"]) {
    const report = buildGlobalSkillCoverageReport(globalSkills, getRaceEngine(version));
    const counts = group => ({
      total: group.skillCount,
      implemented: group.fullyModeledSkillCount,
      partial: group.partiallyModeledSkillCount,
      unsupported: group.unsupportedSkillCount,
    });
    console.log(version, JSON.stringify({
      catalog: counts(report), distinctWithInherited: counts(report.allVariants),
      owner: counts(report.uniqueSkills.owner), inherited: counts(report.uniqueSkills.inherited),
      remaining: report.allVariants.unsupportedSkills.map(row => ({id:row.id,name:row.name,...row.report})),
      partial: report.allVariants.partialSkills.map(row => ({id:row.id,name:row.name,...row.report})),
      conditionTokens: report.unsupportedConditionTokens, effects: report.unsupportedEffectTypes,
    },null,2));
  }
} finally { await vite.close(); }
