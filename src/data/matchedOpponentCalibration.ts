import { defaultRaceEngine, type RaceEngine, type BatchCatalog } from "../domain/race/engineRegistry";
import type { RaceSetup, RaceRunner, Track } from "../domain/race/engines/v4/types";
import type { StatBlock, StatKey } from "../domain/uma/types";
import { isGeneratedOpponent, matchedReferenceRunners, opponentStatCaps } from "./generatedOpponents";

const keys: StatKey[] = ["speed","stamina","power","guts","wit"];
const clamp = (v:number,min:number,max:number) => Math.min(max,Math.max(min,v));
const mean = (xs:number[]) => xs.reduce((sum,v)=>sum+v,0)/Math.max(1,xs.length);
const median = (xs:number[]) => { const a=[...xs].sort((a,b)=>a-b); return (a[Math.floor(a.length/2)]!+a[Math.floor((a.length-1)/2)]!)/2; };
const PILOT_SEEDS=8;
const MAX_ROUNDS=4;
const CHECK_SEEDS=6;
export const matchedCalibrationMaxRaces=PILOT_SEEDS*MAX_ROUNDS+CHECK_SEEDS;

export type MatchedCalibrationProgress = { completed:number; total:number };
export type MatchedCalibrationReport = {
  status:"matched"|"limited"|"fallback";
  pilotRaces:number;
  checkRaces:number;
  referenceCount:number;
  medianGapSeconds:number|null;
  meanAbsoluteGapSeconds:number|null;
};
export type MatchedCalibrationResult = { runners:RaceRunner[]; report:MatchedCalibrationReport };

type Assessment = { errors:Map<string,{gap:number;exhaustion:number}>; medianGap:number; meanGap:number; referenceTime:number; score:number };

/**
 * Construct ordinary competitors, then calibrate their displayed stats against
 * pilot races. Never change player builds, RNG, rules or outcomes. Calibration
 * seeds are disjoint from analysis/replay seeds and the chosen field is frozen.
 */
export async function calibrateMatchedField(
  setup:RaceSetup, catalog:BatchCatalog, track:Track, adjustableIds:ReadonlySet<string>, generationSeed:string,
  options:{engine?:RaceEngine; signal?:AbortSignal; onProgress?:(value:MatchedCalibrationProgress)=>void; yieldBetweenRaces?:()=>Promise<void>}={},
):Promise<MatchedCalibrationResult>{
  const engine=options.engine??defaultRaceEngine;
  const refs=matchedReferenceRunners(track,setup.runners);
  const adjustable=setup.runners.filter(r=>isGeneratedOpponent(r)&&adjustableIds.has(r.id));
  if(!refs.length||!adjustable.length) return {runners:setup.runners,report:{status:"fallback",pilotRaces:0,checkRaces:0,referenceCount:refs.length,medianGapSeconds:null,meanAbsoluteGapSeconds:null}};
  const eligibleIds=new Set(adjustable.map(r=>r.id));
  const original=new Map(adjustable.map(r=>[r.id,r.stats]));
  const refIds=refs.map(r=>r.id);
  const lengthScale=track.distanceMeters/2000;
  // Keep a spread of plausible competitors instead of tuning 8 clones to the
  // exact same finish time. Deterministic staggered offsets are independent of
  // the ordered finishing positions.
  const spread=Math.max(.20,.45*lengthScale);
  const desired=new Map(adjustable.map((r,i)=>[r.id,adjustable.length===1?0:spread*(2*i/(adjustable.length-1)-1)]));
  const pilotSeeds=Array.from({length:PILOT_SEEDS},(_,i)=>`match-pilot::${generationSeed}::${i+1}`);
  const checkSeeds=Array.from({length:CHECK_SEEDS},(_,i)=>`match-check::${generationSeed}::${i+1}`);
  let completed=0;
  const checkAbort=()=>{if(options.signal?.aborted)throw new DOMException("Matching cancelled.","AbortError");};
  const yieldToBrowser=options.yieldBetweenRaces??(()=>new Promise<void>(resolve=>setTimeout(resolve,0)));
  let best:{runners:RaceRunner[]; assessment:Assessment}|undefined;
  let current=setup.runners;
  const tolerance=Math.max(.07,.10*lengthScale);
  async function assess(runners:RaceRunner[],seeds=pilotSeeds):Promise<Assessment>{
    const gaps=new Map(adjustable.map(r=>[r.id,[] as number[]]));
    const exhausted=new Map(adjustable.map(r=>[r.id,0]));
    const refTimes:number[]=[];
    for(const seed of seeds){
      checkAbort();
      const result=engine.simulateRace({...setup,runners,seed,tickSeconds:Math.max(.5,setup.tickSeconds??.5)},catalog);
      const byId=new Map(result.placements.map(p=>[p.runnerId,p.finishTime]));
      const validTimes=refIds.map(id=>byId.get(id)??260).filter(time=>Number.isFinite(time)&&time>0&&time<260);
      // A capped/unfinished reference is not a meaningful target to calibrate.
      const referenceTime=validTimes.length?median(validTimes):NaN;
      if(Number.isFinite(referenceTime))refTimes.push(referenceTime);
      for(const r of adjustable){
        if(!Number.isFinite(referenceTime))continue;
        gaps.get(r.id)!.push((byId.get(r.id)??260)-referenceTime);
        const summary=result.runners.find(s=>s.runnerId===r.id);
        if(summary&&summary.remainingStamina<=1)exhausted.set(r.id,exhausted.get(r.id)!+1);
      }
      completed++;
      options.onProgress?.({completed,total:matchedCalibrationMaxRaces});
      await yieldToBrowser();
    }
    if(!refTimes.length)return {errors:new Map(),medianGap:NaN,meanGap:NaN,referenceTime:NaN,score:Infinity};
    const errors=new Map([...gaps].map(([id,values])=>[id,{gap:mean(values),exhaustion:exhausted.get(id)!/refTimes.length}]));
    const values=[...errors.values()].map(e=>e.gap);
    const medianGap=median(values);
    const meanGap=mean(values.map(Math.abs));
    const offsetError=mean([...errors].map(([id,e])=>Math.abs(e.gap-desired.get(id)!)));
    return {errors,medianGap,meanGap,referenceTime:mean(refTimes),score:1.7*Math.abs(medianGap)+.65*offsetError+.20*meanGap};
  }
  for(let round=0;round<MAX_ROUNDS;round++){
    const assessment=await assess(current);
    checkAbort();
    if(!Number.isFinite(assessment.score))break;
    if(!best||assessment.score<best.assessment.score)best={runners:current,assessment};
    if(Math.abs(assessment.medianGap)<=tolerance&&assessment.meanGap<=Math.max(.30,.42*lengthScale))break;
    if(round===MAX_ROUNDS-1)break;
    const revised=current.map(r=>{
      if(!eligibleIds.has(r.id))return r;
      const {gap,exhaustion}=assessment.errors.get(r.id)!;
      const error=gap-desired.get(r.id)!;
      if(Math.abs(error)<tolerance*.6)return r;
      // A time error maps to a bounded change in training quality. The
      // response is intentionally damped because positioning is nonlinear.
      const step=clamp(Math.exp(24*error/Math.max(35,assessment.referenceTime)),.65,1.45);
      const base=original.get(r.id)!;
      const next=Object.fromEntries(keys.map(key=>{
        let factor=step;
        if(key==="stamina")factor=error>0&&exhaustion>0?1.30: Math.max(1,step*.96);
        // Preserve course-fit stamina when reducing speed; never deliberately
        // create an exhausted opponent just to mimic a weak reference.
        const floor=key==="stamina"?Math.max(200,base.stamina*.85):Math.max(120,base[key]*.40);
        const ceiling=opponentStatCaps[key];
        return [key,Math.round(clamp(r.stats[key]*factor,Math.min(floor,ceiling),ceiling))];
      })) as StatBlock;
      return {...r,stats:next};
    });
    if(revised.every((r,i)=>keys.every(k=>r.stats[k]===current[i].stats[k])))break;
    current=revised;
  }
  if(!best)return {runners:setup.runners,report:{status:"limited",pilotRaces:completed,checkRaces:0,referenceCount:refs.length,medianGapSeconds:null,meanAbsoluteGapSeconds:null}};
  // Independent checks label the closest field; never optimize on these seeds.
  const checked=await assess(best.runners,checkSeeds);
  checkAbort();
  const {medianGap,meanGap}=checked;
  return {runners:best.runners,report:{
    status:Math.abs(medianGap)<=Math.max(.22,.28*lengthScale)&&meanGap<=Math.max(.55,.70*lengthScale)?"matched":"limited",
    pilotRaces:completed-CHECK_SEEDS,checkRaces:CHECK_SEEDS,referenceCount:refs.length,medianGapSeconds:Number.isFinite(medianGap)?medianGap:null,meanAbsoluteGapSeconds:Number.isFinite(meanGap)?meanGap:null,
  }};
}
