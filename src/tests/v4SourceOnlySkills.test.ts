import { describe, expect, it } from "vitest";
import { catalog } from "../data/catalog";
import { createGlobalSkillEngineMap, unmodeledSourceSkillOptions } from "../data/skills";
import { getRaceEngine } from "../domain/race/engineRegistry";
import { createV4GlobalSkillEngineMap } from "../domain/race/engines/v4/skillMetadata";
import { buildEquippedCoverage } from "../validation/globalSkillCoverage";
import { resolveActiveSkillIds } from "../domain/skills/selection";
import { analyzeSkillImpact } from "../domain/race/skillImpact";

describe("V4 source-only spirit skills",()=>{
  it("keeps ten exact source records separate from Global availability and interprets their effects",()=>{
    const map=createV4GlobalSkillEngineMap();
    const official=createGlobalSkillEngineMap();
    const v4=getRaceEngine("v4");
    expect(official.size).toBe(956);
    expect(map.size).toBe(966);
    for(const option of unmodeledSourceSkillOptions){
      expect(official.has(option.id)).toBe(false);
      const skill=map.get(option.id)!;
      expect(skill.availability.globalReleased).toBe(false);
      expect(v4.getGlobalSkillModelingReport(skill)).toMatchObject({modeled:true,partial:false});
    }
  });
  it("models an explicitly equipped source-only skill in V4 and never retroactively in V3",async()=>{
    const base={...catalog.runners[0]!,uniqueSkillId:"",skillIds:["gt-210012"],stats:{...catalog.runners[0]!.stats,wit:1400},id:"spirit"};
    const setup={seed:"source-only",trackId:catalog.tracks.find(t=>t.id==="gt-10504")!.id,groundCondition:"firm" as const,weather:"sunny" as const,runners:[base]};
    const v4=getRaceEngine("v4");
    const batch=v4.simulateRaceBatch(setup,catalog,8);
    const skill=batch.runners[0]!.skills.find(s=>s.skillId==="gt-210012")!;
    expect(skill.modeled).toBe(true);
    expect(skill.activationCount).toBeGreaterThan(0);
    const report=await analyzeSkillImpact(batch,catalog,base.id,8,{engine:v4});
    expect(report.rows.map(r=>r.skillId)).toEqual(["gt-210012"]);
    expect(report.rows[0]!.secondsSaved).toBeGreaterThan(0);
    const v3=getRaceEngine("v3").simulateRaceBatch(setup,catalog,8);
    expect(v3.runs.flatMap(r=>r.skillEvents).some(e=>e.skillId==="gt-210012")).toBe(false);
    expect(buildEquippedCoverage([base],[],v4)).toMatchObject({equippedCount:1,modeledCount:1});
  });
  it("does not double-count the lower spirit rank",()=>{
    expect(resolveActiveSkillIds(["gt-210011","gt-210012"],unmodeledSourceSkillOptions)).toEqual(["gt-210011"]);
  });
});
