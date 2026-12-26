import { describe, expect, it, vi } from "vitest";
import { catalog } from "../data/catalog";
import { generateOpponents } from "../data/generatedOpponents";
import { createGlobalSkillEngineMap, globalSkills } from "../data/skills";
import { defaultRaceEngine, type RaceEngine } from "../domain/race/engineRegistry";
import type { RaceResult, RaceSetup } from "../domain/race/engines/v4/types";
import { getSkillBudgetCandidates, inspectSkillBudgetBaseline, optimizeSkillBudget, priceSkillPortfolio } from "../domain/race/skillBudgetOptimizer";
const track=catalog.tracks.find(t=>t.id==="gt-10504")!;
const player={...catalog.runners[0]!,id:"skill-planner-personal",skillIds:["gt-200352"],mood:"normal" as const};
const opponents=generateOpponents({track,count:3,seed:"fixed-skill-planner",strength:"standard"});
const setup:RaceSetup={seed:"batch-seed",trackId:track.id,groundCondition:"firm",weather:"sunny",season:"spring",grade:100,runners:[player,...opponents]};
const request={runnerId:player.id,budget:340,availableSkillIds:["gt-200351","gt-200361","gt-200172"],objective:"time" as const,searchCandidates:8,searchRaces:2,holdoutRaces:4};
const yieldNow=async()=>{};
function fakeRace(input:RaceSetup, reverse=false):RaceResult {
  const placements=input.runners.map(r=>({runnerId:r.id,runnerName:r.name,place:0,finishTime:r.id===player.id
    ?100-(reverse&&input.seed.startsWith("skill-budget-holdout::")?-1:1)*(
      Number(r.skillIds.includes("gt-200351"))*5+Number(r.skillIds.includes("gt-200361"))*4+Number(r.skillIds.includes("gt-200172"))*2)
    :98})).sort((a,b)=>a.finishTime-b.finishTime).map((p,i)=>({...p,place:i+1}));
  return{seed:input.seed,tickSeconds:input.tickSeconds??.5,placements,skillEvents:[],timeline:[],warnings:[],runners:[]};
}
describe("skill point accounting and accessible candidates",()=>{
  it("charges each prerequisite once and activates only highest selected tier",()=>{
    const gold=priceSkillPortfolio(["gt-200351","gt-200352","gt-200351"],player.uniqueSkillId);
    expect(gold).toEqual({cost:340,purchasedSkillIds:["gt-200351","gt-200352"],activeSkillIds:["gt-200351"]});
    const shared=priceSkillPortfolio(["gt-200014","gt-200011","gt-200012"],player.uniqueSkillId);
    expect(shared.cost).toBe(330);
    expect(shared.activeSkillIds).toEqual(["gt-200014"]);
    expect(priceSkillPortfolio(["gt-200014"],player.uniqueSkillId)).toEqual(shared);
    expect(priceSkillPortfolio([player.uniqueSkillId,"gt-200352"],player.uniqueSkillId).cost).toBe(170);
  });
  it("includes only catalog-priceable, explicit inherited choices (never owner/evolved skills)",()=>{
    const options=getSkillBudgetCandidates(player.uniqueSkillId);
    const gold=options.find(o=>o.id==="gt-200351");
    expect(gold).toMatchObject({cost:170,closureCost:340,prerequisiteIds:["gt-200352"],inherited:false});
    expect(options.find(o=>o.id==="gt-100101111")).toBeUndefined();
    expect(options.find(o=>o.id===player.uniqueSkillId)).toBeUndefined();
    const inherited=options.find(o=>o.inherited);
    expect(inherited).toBeDefined();
    expect(inherited?.closureCost).toBe(inherited?.cost);
    const ownGene=globalSkills.find(s=>`gt-${s.id}`===player.uniqueSkillId)?.geneVersion?.id;
    if(ownGene) expect(options.find(o=>o.id===`gt-${ownGene}`)).toBeUndefined();
    expect(()=>priceSkillPortfolio(["gt-100101111"],player.uniqueSkillId)).toThrow(/evolved/);
    expect(()=>priceSkillPortfolio(["gt-999999999"],player.uniqueSkillId)).toThrow(/Unknown/);
  });
});
describe("bounded skill-budget optimizer",()=>{
  it("preserves the field and owner skill, pays prerequisite costs, respects budget and paired held-out bank",async()=>{
    const calls:RaceSetup[]=[];
    const engine={...defaultRaceEngine,simulateRace:vi.fn((input:RaceSetup)=>{calls.push(structuredClone(input));return fakeRace(input);})} as RaceEngine;
    const before=structuredClone(setup);
    const result=await optimizeSkillBudget({...setup,tickSeconds:.25},catalog,request,{engine,yieldBetweenRaces:yieldNow});
    expect(setup).toEqual(before);
    expect(result.baseline.cost).toBe(170);
    expect(result.candidate.cost).toBe(340);
    expect(result.candidate.activeSkillIds).toEqual(["gt-200351"]);
    expect(result.addedSkillIds).toEqual(["gt-200351"]);
    expect(result.removedSkillIds).toEqual(["gt-200352"]);
    expect(result.addedPurchasedSkillIds).toEqual(["gt-200351"]);
    expect(result.removedPurchasedSkillIds).toEqual([]);
    expect(result.comparison.improved).toBe(true);
    expect(result.search.totalRaces).toBe(calls.length);
    const firstHoldout=calls.findIndex(c=>c.seed.startsWith("skill-budget-holdout::"));
    expect(firstHoldout).toBe(result.search.evaluated*request.searchRaces);
    for(let i=0;i<firstHoldout;i+=request.searchRaces) expect(calls.slice(i,i+request.searchRaces).map(c=>c.seed)).toEqual(result.search.trainingSeeds);
    expect(calls.slice(firstHoldout,firstHoldout+request.holdoutRaces).map(c=>c.seed)).toEqual(result.search.holdoutSeeds);
    expect(calls.slice(firstHoldout+request.holdoutRaces).map(c=>c.seed)).toEqual(result.search.holdoutSeeds);
    for(const call of calls){
      expect(call.runners.slice(1)).toEqual(opponents);
      const {skillIds,...metadata}=call.runners[0];
      const {skillIds:_skillIds,...fixedMetadata}=player;
      expect(metadata).toEqual(fixedMetadata);
      expect(call.grade).toBe(100);
      expect(priceSkillPortfolio(skillIds,player.uniqueSkillId).cost).toBeLessThanOrEqual(request.budget);
      expect(skillIds.every(id=>player.skillIds.includes(id)||request.availableSkillIds.includes(id))).toBe(true);
      expect(call.seed).not.toBe(setup.seed);
      expect(call.tickSeconds).toBe(call.seed.startsWith("skill-budget-holdout::")?.25:.5);
    }
  });
  it("doesn't reselect when holdout rejects a training winner or mutate constraints",async()=>{
    const go=(reverse:boolean)=>optimizeSkillBudget(setup,catalog,request,{
      engine:{...defaultRaceEngine,simulateRace:(input:RaceSetup)=>fakeRace(input,reverse)},yieldBetweenRaces:yieldNow,
    });
    const good=await go(false),bad=await go(true);
    expect(good.candidate.activeSkillIds).toEqual(bad.candidate.activeSkillIds);
    expect(bad.comparison.improved).toBe(false);
    expect(bad.comparison.secondsSaved).toBeLessThan(0);
    expect(await go(false)).toEqual(good);
  });
  it("preserves locked active tiers and never silently repairs an over-budget baseline",async()=>{
    const simulated=vi.fn((input:RaceSetup)=>fakeRace(input));
    const engine={...defaultRaceEngine,simulateRace:simulated} as RaceEngine;
    const result=await optimizeSkillBudget(setup,catalog,{...request,lockedSkillIds:["gt-200352"]},{engine,yieldBetweenRaces:yieldNow});
    expect(result.candidate.activeSkillIds.includes("gt-200352")).toBe(true);
    expect(result.candidate.activeSkillIds.includes("gt-200351")).toBe(false);
    simulated.mockClear();
    await expect(optimizeSkillBudget(setup,catalog,{...request,budget:169},{engine})).rejects.toThrow(/above the requested/);
    await expect(optimizeSkillBudget(setup,catalog,{...request,availableSkillIds:["gt-100101111"]},{engine})).rejects.toThrow(/evolved/);
    await expect(optimizeSkillBudget(setup,catalog,{...request,availableSkillIds:[player.uniqueSkillId]},{engine})).rejects.toThrow(/owner unique/);
    expect(simulated).not.toHaveBeenCalled();
  });
  it("retains known evolved, source-only and unmapped skills while excluding their unknown costs from adjustable SP",async()=>{
    const fixedPlayer={...player,skillIds:["gt-100101111","gt-210011","gt-200352"],unmappedSkillNames:["Unrecognized skill name"]};
    const fixedSetup={...setup,runners:[fixedPlayer,...opponents]};
    const inspected=inspectSkillBudgetBaseline(fixedPlayer,defaultRaceEngine,catalog);
    expect(inspected.portfolio.cost).toBe(170);
    expect(inspected.fixedSkillIds).toEqual(["gt-100101111","gt-210011"]);
    expect(inspected.unmappedSkillNames).toEqual(["Unrecognized skill name"]);
    const seen:RaceSetup[]=[];
    const result=await optimizeSkillBudget(fixedSetup,catalog,request,{
      engine:{...defaultRaceEngine,simulateRace:(input:RaceSetup)=>{seen.push(structuredClone(input));return fakeRace(input);}},
      yieldBetweenRaces:yieldNow,
    });
    expect(result.fixedSkillIds).toEqual(inspected.fixedSkillIds);
    expect(result.baseline.cost).toBe(170);
    expect(result.candidate.cost).toBe(340);
    expect(result.unmappedSkillNames).toEqual(inspected.unmappedSkillNames);
    for(const input of seen){
      expect(input.runners[0].skillIds).toEqual(expect.arrayContaining(inspected.fixedSkillIds));
      expect(input.runners[0].unmappedSkillNames).toEqual(inspected.unmappedSkillNames);
    }
    expect(()=>inspectSkillBudgetBaseline({...fixedPlayer,skillIds:["gt-999999999"]},defaultRaceEngine,catalog)).toThrow(/Unknown skill ID/);
  });
  it("cancels without publishing a candidate",async()=>{
    const controller=new AbortController();
    const simulateRace=vi.fn((input:RaceSetup)=>fakeRace(input));
    await expect(optimizeSkillBudget(setup,catalog,request,{engine:{...defaultRaceEngine,simulateRace},signal:controller.signal,onProgress:p=>{if(p.completed===1)controller.abort();},yieldBetweenRaces:yieldNow})).rejects.toMatchObject({name:"AbortError"});
    expect(simulateRace).toHaveBeenCalledTimes(1);
  });
  it("uses real V4 held-out results against identical opponents",async()=>{
    const result=await optimizeSkillBudget(setup,catalog,{...request,searchCandidates:4},{yieldBetweenRaces:yieldNow});
    expect(result.engineId).toBe("v4");
    expect(result.setup).toEqual(setup);
    const map=createGlobalSkillEngineMap();
    for(const portfolio of [result.baseline,result.candidate]){
      expect(portfolio.cost).toBe(portfolio.purchasedSkillIds.reduce((n,id)=>n+(map.get(id)?.cost??0),0));
      const runs=result.search.holdoutSeeds.map(seed=>defaultRaceEngine.simulateRace({...setup,seed,runners:[{...player,skillIds:portfolio.activeSkillIds},...opponents]},catalog).placements.find(row=>row.runnerId===player.id)!);
      expect(portfolio.metrics.averagePlace).toBe(runs.reduce((n,r)=>n+r.place,0)/runs.length);
      expect(portfolio.metrics.averageFinishTime).toBe(runs.reduce((n,r)=>n+r.finishTime,0)/runs.length);
    }
  },30000);
});
