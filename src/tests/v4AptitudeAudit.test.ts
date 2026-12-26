import { describe, expect, it } from "vitest";
import { raceMechanicWit, targetSpeed } from "../domain/race/engines/v4/formulas";
import { defaultRaceTuning } from "../domain/race/engines/v4/tuning";
import { createRaceRuntimeState } from "../domain/race/engines/v4/engineState";
import { createV4GlobalSkillEngineMap } from "../domain/race/engines/v4/skillMetadata";
import { catalog } from "../data/catalog";
import type { AptitudeRank } from "../domain/uma/types";
describe("V4 aptitude coefficients",()=>{
  it("preserves exact source distance-speed modifier ratios in late race",()=>{
    const base=20, phaseBase=base*0.975;
    const bonus=(rank:AptitudeRank)=>targetSpeed(base,1000,600,"late","pace",rank,0,defaultRaceTuning)-phaseBase;
    for(const [rank,coef] of [["S",1.05],["A",1],["B",.9],["C",.8],["D",.6],["E",.4],["F",.2],["G",.1]] as const){
      expect(bonus(rank)/bonus("A")).toBeCloseTo(coef,8);
    }
  });
  it("style aptitude modifies mechanic Wit, not pre-race skill Wit",()=>{
    expect(raceMechanicWit(800,840,"B")).toBe(720);
    expect(raceMechanicWit(800,840,"C")).toBe(640);
    expect(raceMechanicWit(800,840,"S")).toBeCloseTo(920);
    expect(raceMechanicWit(800,840,"A")).toBe(840);
    const track=catalog.tracks[0]!;
    const runner={...catalog.runners[1]!,uniqueSkillId:"",skillIds:["gt-201252"]};
    const build=(rank:AptitudeRank)=>({...runner,aptitudes:{...runner.aptitudes,strategy:{...runner.aptitudes.strategy,front:rank}}});
    const state=(rank:AptitudeRank)=>createRaceRuntimeState({seed:"s",trackId:track.id,weather:"sunny",groundCondition:"firm",runners:[build(rank)]},track,catalog.skills,createV4GlobalSkillEngineMap(),defaultRaceTuning).runners[0]!;
    expect(state("A").triggers.skillActivationRolls).toEqual(state("G").triggers.skillActivationRolls);
  });
});
