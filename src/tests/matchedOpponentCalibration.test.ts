import { describe, expect, it, vi } from "vitest";
import { catalog } from "../data/catalog";
import { generateOpponents, matchedReferenceRunners, opponentStatCaps } from "../data/generatedOpponents";
import { calibrateMatchedField, matchedCalibrationMaxRaces } from "../data/matchedOpponentCalibration";
import { defaultRaceEngine, type RaceEngine } from "../domain/race/engineRegistry";
import type { RaceSetup, RaceResult } from "../domain/race/engines/v4/types";
const track=catalog.tracks.find(t=>t.id==="gt-10504")!;
const personal={...catalog.runners[0]!,id:"personal",stats:{speed:1000,stamina:800,power:750,guts:600,wit:650},skillIds:[],mood:"normal" as const};
const generated=generateOpponents({track,count:3,seed:"matched-test",strength:"standard"});
const fixed={...generated[0]!,id:"generated-opponent-fixed"};
const fresh=generated.slice(1);
const setup:RaceSetup={seed:"actual-race-seed",trackId:track.id,groundCondition:"firm",weather:"sunny",season:"spring",grade:100,runners:[personal,fixed,...fresh]};
const adjustable=new Set(fresh.map(r=>r.id));
const yieldImmediately=async()=>{};
function fakeRace(input:RaceSetup):RaceResult{
 const placements=input.runners.map(r=>({runnerId:r.id,runnerName:r.name,place:0,finishTime:100-r.stats.speed/100-r.stats.power/500}))
 .sort((a,b)=>a.finishTime-b.finishTime).map((p,i)=>({...p,place:i+1}));
 return {seed:input.seed,tickSeconds:.5,placements,skillEvents:[],timeline:[],warnings:[],runners:[]};
}
describe("performance-matched generation",()=>{
 it("uses held-apart pilot seeds, adjusts only requested temporary builds, and respects caps",async()=>{
   const calls:RaceSetup[]=[];
   const engine={...defaultRaceEngine,simulateRace:vi.fn((input:RaceSetup)=>{calls.push(structuredClone(input));return fakeRace(input);})} as RaceEngine;
   const before=structuredClone(setup);
   const report=await calibrateMatchedField(setup,catalog,track,adjustable,"match-seed",{engine,yieldBetweenRaces:yieldImmediately});
   expect(setup).toEqual(before);
   expect(report.runners[0]).toBe(personal);
   expect(report.runners[1]).toBe(fixed);
   expect(report.report.pilotRaces).toBeGreaterThan(0);
   expect(calls.filter(call=>call.seed.startsWith("match-check::")).length).toBe(report.report.checkRaces);
   expect(calls.length).toBe(report.report.pilotRaces+report.report.checkRaces);
   expect(calls.length).toBeLessThanOrEqual(matchedCalibrationMaxRaces);
   expect(calls.every(call=>(call.seed.startsWith("match-pilot::match-seed::")||call.seed.startsWith("match-check::match-seed::"))&&call.seed!==setup.seed&&call.grade===100)).toBe(true);
   expect(report.runners.slice(2).some((r,i)=>r.stats.speed<fresh[i]!.stats.speed)).toBe(true);
   for(const r of report.runners.slice(2))for(const key of Object.keys(opponentStatCaps) as (keyof typeof opponentStatCaps)[])expect(r.stats[key]).toBeLessThanOrEqual(opponentStatCaps[key]);
   const again=await calibrateMatchedField(setup,catalog,track,adjustable,"match-seed",{engine,yieldBetweenRaces:yieldImmediately});
   expect(again).toEqual(report);
   const playerTime=fakeRace(setup).placements.find(p=>p.runnerId===personal.id)!.finishTime;
   const gap=(s:RaceSetup)=>Math.abs(fakeRace(s).placements.filter(p=>adjustable.has(p.runnerId)).reduce((n,p)=>n+p.finishTime-playerTime,0)/fresh.length);
   expect(gap({...setup,runners:report.runners})).toBeLessThan(gap(setup));
 });
 it("does not treat non-course-fit or generated entrants as a reference",async()=>{
   const wrong={...personal,aptitudes:{...personal.aptitudes,distance:{...personal.aptitudes.distance,medium:"G" as const}}};
   expect(matchedReferenceRunners(track,[wrong,fixed])).toEqual([]);
   const simulateRace=vi.fn(fakeRace);
   const result=await calibrateMatchedField({...setup,runners:[wrong,...generated]},catalog,track,new Set(generated.map(r=>r.id)),"fallback",{engine:{...defaultRaceEngine,simulateRace},yieldBetweenRaces:yieldImmediately});
   expect(result.report.status).toBe("fallback");expect(simulateRace).not.toHaveBeenCalled();
 });
 it("honors cancellation before publishing any field",async()=>{
   const controller=new AbortController();
   await expect(calibrateMatchedField(setup,catalog,track,adjustable,"cancel",{engine:{...defaultRaceEngine,simulateRace:fakeRace},signal:controller.signal,onProgress:()=>controller.abort(),yieldBetweenRaces:yieldImmediately})).rejects.toMatchObject({name:"AbortError"});
 });
 it("generates a low-stat skill-less reference without imposing the old five-skill floor",()=>{
   const player={...personal,stats:{speed:420,stamina:440,power:410,guts:300,wit:350}};
   const field=generateOpponents({track,count:4,seed:"low-test",strength:"matched",selectedRunners:[player]});
   expect(field.every(r=>r.skillIds.length===0)).toBe(true);
   expect(field.every(r=>r.stats.speed<700)).toBe(true);
 });
 it("materializes a reproducible actual-engine field for a weaker personal runner",async()=>{
   const player={...personal,stats:{speed:420,stamina:440,power:410,guts:300,wit:350}};
   const field=generateOpponents({track,count:4,seed:"actual-match-regression",strength:"matched",selectedRunners:[player]});
   const race={...setup,runners:[player,...field]};
   const result=await calibrateMatchedField(race,catalog,track,new Set(field.map(r=>r.id)),"actual-regression",{yieldBetweenRaces:yieldImmediately});
   expect(result.runners[0]).toEqual(player);
   const heldout=defaultRaceEngine.simulateRaceBatch({...race,runners:result.runners,seed:"not-pilot"},catalog,12);
   const p=heldout.runners.find(r=>r.runnerId===player.id)!;
   const opponentTimes=heldout.runners.filter(r=>r.runnerId!==player.id).map(r=>r.averageFinishTime);
   expect(Math.abs(opponentTimes.reduce((a,b)=>a+b,0)/opponentTimes.length-p.averageFinishTime)).toBeLessThan(1.4);
   expect(p.averagePlace).toBeLessThan(field.length+1);
 },30000);
});
