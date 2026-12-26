import { describe, expect, it } from "vitest";
import { createGlobalSkillEngineMap, globalSkills, type GlobalSkill } from "../data/skills";
import { catalog } from "../data/catalog";
import {
  getGlobalSkillModelingReport,
  resolveGlobalSkillActivation,
  updateGlobalSkillPreconditions,
  type GlobalSkillContext,
} from "../domain/race/engines/v4/globalSkillModel";
import { createRaceRuntimeState, type RuntimeRunner } from "../domain/race/engines/v4/engineState";
import { getCourseSkillGeometry, requiresWitCheck, withSkillMechanics } from "../domain/race/engines/v4/skillMetadata";
import { defaultRaceTuning } from "../domain/race/engines/v4/tuning";
import { isVisibleAhead, visionDistanceMeters } from "../domain/race/engines/v4/vision";
import { selectTargetedEffectRecipients, applyTargetedEffect } from "../domain/race/engines/v4/targetedEffects";
import { advanceRushState } from "../domain/race/engines/v4/rush";
import { updateRunnerPathing } from "../domain/race/engines/v4/pathing";
import { simulateRace } from "../domain/race/engines/v4/simulateRace";
import type { RaceSetup } from "../domain/race/engines/v4/types";

const actual = new Map([...createGlobalSkillEngineMap()].map(([id, skill]) => [id, withSkillMechanics(skill)]));
const ctx: GlobalSkillContext = {
  second: 45, elapsedMs: 45000, previousDistanceMeters: 1300, distanceMeters: 1320,
  activatedSkillCount: 4, phase: "late", segment: { startMeters: 1200, endMeters: 1400, kind: "corner" },
  order: 2, runnerCount: 9, orderRate: 22.22, distanceRate: 66, remainDistance: 680,
  hpPercent: 80, strategy: "pace", weather: "sunny", groundCondition: "firm", surface: "turf",
  distanceCategory: "medium", rotation: "clockwise", trackId: 10005, laneType: 0,
  isMoveLane: 0, changeOrder: 0, isOvertake: false, bashinDiffInfront: 1,
  bashinDiffBehind: 2, nearCount: 0, infrontNearLaneTime: 0, behindNearLaneTime: 0,
  behindNearLaneTimeSet1: 0, blockedFront: false, blockedSideSeconds: 0, blockedFrontSeconds: 0,
};
const skill = (id: string) => actual.get("gt-" + id)!;
const custom = (condition: string): GlobalSkill => ({
  ...skill("202332"), id: "test-skill",
  conditionGroups: [{ condition, precondition: null, baseTimeMs: 30000, cooldownMs: null, effects: [{ type: 27, value: 2000 }] }],
});
const fixtureTrack = catalog.tracks.find(t => t.id === "gt-10506") ?? catalog.tracks.find(t => t.distanceMeters === 2000 && t.surface === "turf")!;
const setup: RaceSetup = { seed: "v4-mechanics", trackId: fixtureTrack.id, weather: "sunny", groundCondition: "firm",
  runners: [
    { ...catalog.runners[0]!, id: "source", strategy: "front", uniqueSkillId: "", skillIds: [], stats: {speed: 1400, stamina: 1400, power: 1200, guts: 1000, wit: 1200}, mood: "normal" },
    { ...catalog.runners[1]!, id: "rival", strategy: "front", uniqueSkillId: "", skillIds: [], stats: {speed: 800, stamina: 900, power: 700, guts: 600, wit: 400}, mood: "normal" },
  ],
};
function runtime(entries: RaceSetup["runners"] = setup.runners) {
  return createRaceRuntimeState({ ...setup, runners: entries }, fixtureTrack, catalog.skills, actual, defaultRaceTuning).runners;
}

describe("V4 source-backed skill conditions", () => {
  it("uses seconds for accumulatetime and rounded order-rate ranks", () => {
    expect(resolveGlobalSkillActivation(custom("accumulatetime>=5"), {...ctx, second: 4.5, elapsedMs: 4500})).toBeNull();
    expect(resolveGlobalSkillActivation(custom("accumulatetime>=5"), {...ctx, second: 5, elapsedMs: 5000})).not.toBeNull();
    expect(resolveGlobalSkillActivation(custom("order_rate<=40"), {...ctx, order: 4, orderRate: 44.4})).not.toBeNull();
    expect(resolveGlobalSkillActivation(custom("order_rate<=40"), {...ctx, order: 5, orderRate: 55.5})).toBeNull();
  });
  it("latched halfway preconditions let Sunny Breeze activate at second place later", () => {
    const zephyr = skill("100781");
    const latches = new Set<number>();
    updateGlobalSkillPreconditions(zephyr, {...ctx, distanceRate: 50, orderRateOut20Continue: false}, latches);
    expect(latches.size).toBe(0);
    updateGlobalSkillPreconditions(zephyr, {...ctx, distanceRate: 50, orderRateOut20Continue: true}, latches);
    const finalCorner = {...ctx, isFinalCornerLaterHalf: true, orderRateOut20Continue: false, distanceDiffRate: 25};
    expect(resolveGlobalSkillActivation(zephyr, finalCorner)).toBeNull();
    expect(resolveGlobalSkillActivation(zephyr, finalCorner, {preconditionsMet: latches})?.effects.acceleration).toBeCloseTo(.2);
    expect(resolveGlobalSkillActivation(zephyr, {...finalCorner, isFinalCornerLaterHalf: false}, {preconditionsMet: latches})).toBeNull();
  });
  it("uses the actual corner number, source straight frontType, and whole-corner geometry", () => {
    const geometry = getCourseSkillGeometry(fixtureTrack)!;
    expect(geometry.corners.every(c => c.number >= 1 && c.number <= 4)).toBe(true);
    expect(geometry.straights.every(s => s.frontType === 1 || s.frontType === 2)).toBe(true);
    expect(resolveGlobalSkillActivation(custom("corner==3"), {...ctx, cornerNumber: 2})).toBeNull();
    expect(resolveGlobalSkillActivation(custom("corner==3"), {...ctx, cornerNumber: 3})).not.toBeNull();
    expect(resolveGlobalSkillActivation(custom("straight_front_type==2"), {...ctx, straightFrontType: 1})).toBeNull();
    expect(resolveGlobalSkillActivation(custom("straight_front_type==2"), {...ctx, straightFrontType: 2})).not.toBeNull();
  });
  it("handles grade and actual spurt mode without guessing missing data", () => {
    expect(resolveGlobalSkillActivation(custom("grade==100"), ctx)).toBeNull();
    expect(resolveGlobalSkillActivation(custom("grade==100"), {...ctx, grade: 100})).not.toBeNull();
    expect(resolveGlobalSkillActivation(custom("is_lastspurt==1"), {...ctx, phase: "lastSpurt", isLastSpurtMode: false})).toBeNull();
    expect(resolveGlobalSkillActivation(custom("is_lastspurt==1&lastspurt==2"), {...ctx, phase: "late", isLastSpurtMode: true, lastSpurtType: 2})).not.toBeNull();
    const gradeDependent = simulateRace({...setup,runners:[{...setup.runners[0],uniqueSkillId:"gt-100471"},setup.runners[1]]},catalog);
    expect(gradeDependent.warnings.some(w=>w.code==="missing_race_grade")).toBe(true);
  });
  it("evaluates supported OR branches without falsely classifying unknown branches as complete", () => {
    const s = custom("running_style==2@unexplored_flag==1");
    expect(getGlobalSkillModelingReport(s)).toMatchObject({modeled: true, partial: true, unsupportedConditionTokens: ["unexplored_flag==1"]});
    expect(resolveGlobalSkillActivation(s, ctx)).not.toBeNull();
    expect(resolveGlobalSkillActivation(s, {...ctx, strategy: "front"})).toBeNull();
  });
  it("does not silently use stale numeric target metadata", () => {
    const base = createGlobalSkillEngineMap().get("gt-201121")!;
    const changed = {...base, conditionGroups: base.conditionGroups.map(g => ({...g, baseTimeMs: 12345}))};
    expect(getGlobalSkillModelingReport(changed)).toMatchObject({modeled:false, unsupportedMechanics:["missing effect targeting metadata"]});
  });
  it("reports complete interpreter coverage for every distinct imported skill", () => {
    const all = [...actual.values()];
    expect(all.length).toBe(new Set(all.map(s=>s.id)).size);
    const reports = all.map(s => ({name:s.name, report:getGlobalSkillModelingReport(s)}));
    const unsupported = reports.filter(s=>!s.report.modeled);
    const partial = reports.filter(s=>s.report.partial);
    console.log("V4 coverage", all.length, all.length-unsupported.length, unsupported.map(s=>[s.name,s.report.unsupportedMechanics]), "partial", partial.map(s=>s.name));
    expect(unsupported).toEqual([]);
    expect(partial).toEqual([]);
    expect(getGlobalSkillModelingReport(skill("100781")).modeled).toBe(true);
    expect(getGlobalSkillModelingReport(skill("201121")).modeled).toBe(true);
    expect(globalSkills.length).toBe(836);
  });
});

describe("V4 source-backed actual runner behavior", () => {
  it("uses pre-race unmodified base stats for green thresholds", () => {
    expect(resolveGlobalSkillActivation(skill("202332"), {...ctx, surface: "dirt", basePower: 1200})?.effects.stats.speed).toBe(40);
    expect(resolveGlobalSkillActivation(skill("202332"), {...ctx, surface: "dirt", basePower: 1150})?.effects.stats.speed).toBe(20);
    expect(resolveGlobalSkillActivation(skill("202332"), {...ctx, surface: "turf", basePower: 1200})).toBeNull();
    expect(resolveGlobalSkillActivation(skill("202252"), {...ctx, surface: "dirt", isDirtGrade: false})).toBeNull();
    expect(resolveGlobalSkillActivation(skill("202252"), {...ctx, surface: "dirt", isDirtGrade: true})?.effects.stats.speed).toBe(40);
  });
  it("owner skills bypass Wit roll, inherited versions retain their own roll", () => {
    expect(requiresWitCheck(skill("100661"))).toBe(false);
    expect(requiresWitCheck(skill("900661"))).toBe(true);
    const [owner] = runtime([{...setup.runners[0], uniqueSkillId:"gt-100661"}]);
    expect(owner.triggers.skillActivationRolls?.["gt-100661"]).toBeUndefined();
  });
  it("Savvy adds passive Wit and persistent vision only on compatible strategy", () => {
    const [baseline] = runtime();
    const [savvy] = runtime([{...setup.runners[0], skillIds:["gt-201522"]}, setup.runners[1]]);
    expect(savvy.adjustedStats.wit - baseline.adjustedStats.wit).toBe(40);
    expect(visionDistanceMeters(savvy)).toBe(25);
    const target = {...baseline, distanceMeters: 23, spatial: {...baseline.spatial, lane:savvy.spatial.lane}};
    expect(isVisibleAhead(savvy,target)).toBe(true);
    expect(isVisibleAhead(baseline,target)).toBe(false);
    const [wrong] = runtime([{...setup.runners[0], strategy:"pace", skillIds:["gt-201522"]}]);
    expect(visionDistanceMeters(wrong)).toBe(20);
  });
  it("Runaway modifies real front pacing and max HP rather than recording a no-op", () => {
    const [base] = runtime();
    const [runaway] = runtime([{...setup.runners[0], skillIds:["gt-202051"]}, setup.runners[1]]);
    expect(runaway.isRunaway).toBe(true);
    expect(runaway.maxStamina).toBeLessThan(base.maxStamina);
    const [wrong] = runtime([{...setup.runners[0], strategy:"pace", skillIds:["gt-202051"]}]);
    expect(wrong.isRunaway).toBe(false);
    const normalRace = simulateRace(setup, catalog);
    const runawayRace = simulateRace({...setup, runners:[{...setup.runners[0],skillIds:["gt-202051"]},setup.runners[1]]}, catalog);
    expect(runawayRace.skillEvents.some(e=>e.skillId==="gt-202051")).toBe(true);
    expect(runawayRace.timeline.find(t=>t.second===10)?.runners[0].distanceMeters)
      .toBeGreaterThan(normalRace.timeline.find(t=>t.second===10)?.runners[0].distanceMeters ?? Infinity);
  });
  it("Turbo BLAST! applies both positive stage and self current-speed penalty only after the first", () => {
    const turbo = skill("100661");
    expect(resolveGlobalSkillActivation(turbo, {...ctx, phase:"lastSpurt", isActivateOtherSkillDetail:false})).toBeNull();
    expect(resolveGlobalSkillActivation(turbo, {...ctx, phase:"lastSpurt", isActivateOtherSkillDetail:true})?.effects.currentSpeed).toBeCloseTo(-.05);
    const race = simulateRace({...setup, runners:[{...setup.runners[0], uniqueSkillId:"gt-100661"}, setup.runners[1]]}, catalog);
    const stages = race.skillEvents.filter(e=>e.skillId==="gt-100661");
    expect(stages.length).toBe(2);
    expect(stages[0].message).toContain("speed");
    expect(stages[1].message).toContain("current speed");
    expect(stages[1].second).toBeGreaterThan(stages[0].second);
  });
  it("targets Frenzied opponents of correct strategy but not allies", () => {
    const [source, target] = runtime();
    source.build.teamId="a"; target.build.teamId="b";
    const ally: RuntimeRunner = {...target, build:{...target.build,id:"ally",teamId:"a"}};
    const other: RuntimeRunner = {...target, build:{...target.build,id:"other", strategy:"pace"}};
    target.rush={...target.rush,active:true,elapsedSeconds:10,maxDurationSeconds:12,nextEndCheckSeconds:12};
    ally.rush=target.rush; other.rush=target.rush;
    const resolved = resolveGlobalSkillActivation(skill("200791"), {...ctx, rushedFrontOpponentCount:1})!;
    const targets = selectTargetedEffectRecipients(source,[source,target,ally,other].map((runner,i)=>({runner,order:i+1})),resolved.effects.targeted[0],ctx.second,44.5);
    expect(targets).toEqual([target]);
    applyTargetedEffect(target, source.build.id, "gt-200791", resolved.effects.targeted[0], ctx.second, 0, defaultRaceTuning);
    expect(target.rush.maxDurationSeconds).toBe(17);
    expect(advanceRushState(target.rush, 2, ()=>.99).active).toBe(true);
    expect(advanceRushState(target.rush, 2, ()=>0).active).toBe(false);
  });
  it("applies vision debuffs to actual in-front opponents and respects the cap", () => {
    const [source, target] = runtime();
    source.distanceMeters=100; target.distanceMeters=110;
    const behind={...target, build:{...target.build,id:"behind"}, distanceMeters:90,activeEffects:[]};
    const resolved= resolveGlobalSkillActivation(skill("201231"), {...ctx,distanceCategory:"long",skillRandomState:{phaseRandomTargets:{2:66}}})!;
    const recipients=selectTargetedEffectRecipients(source,[target,source,behind].map((runner,i)=>({runner,order:i+1})),resolved.effects.targeted[0],ctx.second,44.5);
    expect(recipients).toEqual([target]);
    applyTargetedEffect(target, source.build.id, "gt-201231", resolved.effects.targeted[0],ctx.second,resolved.durationSeconds,defaultRaceTuning);
    expect(visionDistanceMeters(target,45)).toBe(10);
    expect(visionDistanceMeters(behind,45)).toBe(20);
    expect(visionDistanceMeters(target,100)).toBe(20);
  });
  it("Oppression hits a runner who actually healed on the preceding frame", () => {
    const [source,target]=runtime();
    const healed={...target.triggers,activationHistory:[{skillId:"heal",second:44.5,phase:"middle" as const,recoveredStamina:true,distanceRate:51}]};
    target.triggers=healed;
    expect(resolveGlobalSkillActivation(skill("202362"),{...ctx,surface:"dirt",otherCharacterAdvantageSkillTypes:new Set()})).toBeNull();
    const activation=resolveGlobalSkillActivation(skill("202362"),{...ctx,surface:"dirt",otherCharacterAdvantageSkillTypes:new Set([9])})!;
    const recipients=selectTargetedEffectRecipients(source,[source,target].map((runner,i)=>({runner,order:i+1})),activation.effects.targeted[0],45,44.5);
    expect(recipients).toEqual([target]);
    applyTargetedEffect(target, source.build.id,"gt-202362",activation.effects.targeted[0],45,activation.durationSeconds,defaultRaceTuning);
    expect(target.activeEffects.at(-1)?.currentSpeed).toBeCloseTo(-.15);
    expect(source.activeEffects).toHaveLength(0);
  });
  it("Dodging Danger applies fixed lane movement and does not force through blocked sides", () => {
    const [runner]=runtime();
    runner.spatial.lane=.1;
    const activation=resolveGlobalSkillActivation(skill("201262"), {...ctx, strategy:"front", phase:"early", blockedFrontSeconds:1})!;
    expect(activation.effects.fixedLane).toBe(.5);
    runner.activeEffects.push({skillId:"dd",expiresAt:10,speed:0,currentSpeed:0,naturalDeceleration:false,acceleration:0,navigation:.025,fixedLane:.5,stats:{}});
    const neighbors={bashinDiffInfront:null,bashinDiffBehind:null,nearCount:0,infrontNearLane:false,behindNearLane:false,behindNearLaneSet1:false,blockedFront:false,blockedSide:false};
    updateRunnerPathing(runner,neighbors,2,1200,.5,.025);
    expect(runner.spatial.targetLane).toBe(.5);
    expect(runner.spatial.lane).toBeGreaterThan(.1);
    runner.traffic.outerLaneBlocked=true;
    const before=runner.spatial.lane;
    updateRunnerPathing(runner,neighbors,2,1200,.5,.025);
    expect(runner.spatial.lane).toBe(before);
  });
});

import { scaleAbilityValue, scaleAbilityDuration } from "../domain/race/engines/v4/skillScaling";
import { updateAdditionalSkillEffects } from "../domain/race/engines/v4/skillBonusRuntime";

describe("V4 scaled and repeatable skills", () => {
  it("implements bounded source threshold tables and keyed random loss bands", () => {
    expect([.0,.5999,.6,.8999,.9,.999].map(randomRoll=>scaleAbilityValue(-1,8,{randomRoll}))).toEqual([-0,-0,-.02,-.02,-.04,-.04]);
    expect([0,1,2,3,4,10].map(overtakesLateCorners=>scaleAbilityValue(1,11,{overtakesLateCorners}))).toEqual([1,1,1.1,1.2,1.25,1.25]);
    expect([0,2,3,4,5,6,12].map(activatedPassiveSkillCount=>scaleAbilityValue(1,14,{activatedPassiveSkillCount}))).toEqual([0,0,1,1,2,3,3]);
    expect(scaleAbilityValue(.25,19,{distanceDiffTop:19.99})).toBe(.25);
    expect(scaleAbilityValue(.25,19,{distanceDiffTop:20})).toBeCloseTo(.35);
    expect(scaleAbilityDuration(10,2,{distanceDiffTop:30})).toBeCloseTo(12.8);
    expect(scaleAbilityDuration(10,2,{distanceDiffTop:0})).toBe(8);
    expect(scaleAbilityDuration(10,2,{distanceDiffTop:1000})).toBe(16);
    expect([1999,2000,2400,2600,2800,3000,3200,3500].map(currentHp=>scaleAbilityDuration(10,3,{currentHp}))).toEqual([10,15,20,22,25,30,35,40]);
    expect(scaleAbilityValue(1,3,{teamStatSums:{speed:1199,power:2400,guts:3700,wit:2000,stamina:0}})).toBe(.8);
    expect(scaleAbilityValue(1,5,{teamStatSums:{speed:1199,power:2400,guts:3700,wit:2000,stamina:0}})).toBe(1);
    expect(scaleAbilityValue(1,6,{teamStatSums:{speed:1199,power:2400,guts:3700,wit:2000,stamina:0}})).toBe(1.2);
    expect(scaleAbilityValue(1,99,{})).toBeUndefined();
    expect(scaleAbilityDuration(1,99,{})).toBeUndefined();
  });
  it("applies actual Risky Business scaled stamina loss and no default 100% drain", () => {
    const s = skill("202032");
    const context = {...ctx, skillRandomState:{distanceRateAfterRandomTargets:{50:66}}};
    expect(resolveGlobalSkillActivation(s,{...context,randomValueRoll:()=>.3})?.effects.staminaRecoveryRatio).toBe(0);
    expect(resolveGlobalSkillActivation(s,{...context,randomValueRoll:()=>.7})?.effects.staminaRecoveryRatio).toBeCloseTo(-.02);
    expect(resolveGlobalSkillActivation(s,{...context,randomValueRoll:()=>.97})?.effects.staminaRecoveryRatio).toBeCloseTo(-.04);
  });
  it("adds only base bonus initially, then extends duration and applies capped overtake increments", () => {
    const s=skill("100531");
    const activated=resolveGlobalSkillActivation(s,{...ctx,order:5,hasEnteredFinalCorner:true,bashinDiffInfront:.5})!;
    expect(activated.effects.acceleration).toBeCloseTo(.1);
    expect(activated.effects.additionalBonuses).toEqual([{type:31,amount:.1,trigger:1,cap:3}]);
    expect(activated.effects.orderGainDurationSeconds).toBeCloseTo(2);
    const [runner]=runtime();
    runner.activeEffects.push({
      skillId:"red-hot", expiresAt:55, startedAt:45, speed:0,currentSpeed:0,naturalDeceleration:false,
      acceleration:.1,navigation:0,stats:{},orderGainDurationSeconds:2,durationExtensionCount:0,
      additionalBonuses: activated.effects.additionalBonuses.map(b=>({...b,applied:0})),
    });
    for(let n=0;n<5;n++) updateAdditionalSkillEffects(runner,-1,45+n,46+n,defaultRaceTuning);
    expect(runner.activeEffects[0].acceleration).toBeCloseTo(.4);
    expect(runner.activeEffects[0].expiresAt).toBe(61);
  });
  it("skill-triggered additions ignore the parent and cap at their source-defined count", () => {
    const [runner]=runtime();
    runner.activeEffects.push({
      skillId:"lightning", expiresAt:60, startedAt:45, speed:.25,currentSpeed:0,naturalDeceleration:false,
      acceleration:0,navigation:0,stats:{},
      additionalBonuses:[{type:27,amount:.025,trigger:3,cap:2,applied:0}],
    });
    const add=(skillId:string,second:number)=>runner.triggers.activationHistory.push({
      skillId,second,phase:"middle",recoveredStamina:false,distanceRate:50,
    });
    add("lightning",45); updateAdditionalSkillEffects(runner,0,45,45.5,defaultRaceTuning);
    expect(runner.activeEffects[0].speed).toBe(.25);
    add("one",45.5);add("two",45.5);add("three",45.5);
    updateAdditionalSkillEffects(runner,0,45.5,46,defaultRaceTuning);
    expect(runner.activeEffects[0].speed).toBeCloseTo(.3);
    add("four",46); updateAdditionalSkillEffects(runner,0,46,46.5,defaultRaceTuning);
    expect(runner.activeEffects[0].speed).toBeCloseTo(.3);
  });
  it("samples actual corner points, allows cooldown repeats and never exceeds the scaled cooldown", () => {
    const longTrack = catalog.tracks.find(t=>t.distanceMeters===3600 && t.surface==="turf")!;
    const cornerSkill = globalSkills.find(s=>s.name==="Professor of Curvature")!;
    let repeated=false;
    for (let n=0;n<40 && !repeated;n++) {
      const race=simulateRace({...setup, seed:`repeat-${n}`, trackId:longTrack.id, runners:[
        {...setup.runners[0],skillIds:[`gt-${cornerSkill.id}`]},
      ]},catalog,{debugSkills:true});
      const records=race.skillEvents.filter(e=>e.skillId===`gt-${cornerSkill.id}`);
      const points=race.skillDebug?.find(s=>s.skillId===`gt-${cornerSkill.id}`)?.sampledTargets ?? [];
      expect(points.length).toBe(4);
      if(records.length>1) {
        expect(records[1].second-records[0].second).toBeGreaterThanOrEqual(30 * longTrack.distanceMeters/1000 - .01);
        repeated=true;
      }
    }
    expect(repeated).toBe(true);
  });
});
