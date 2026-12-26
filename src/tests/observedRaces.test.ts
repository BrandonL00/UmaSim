import { describe, expect, it, vi } from "vitest";
import { catalog } from "../data/catalog";
import { characterTemplates } from "../data/characters";
import { getRaceEngine, type RaceEngine } from "../domain/race/engineRegistry";
import type { RaceResult, RaceSetup } from "../domain/race/engines/v4/types";
import { compareObservedFixture, parseObservedRaceCorpus, summarizeObservedComparisons, wilson95, type ObservedRaceCorpus } from "../validation/observedRaces";

// Synthetic UNIT TEST only. Never ship these invented measurements as an actual race corpus.
function testCorpus(): ObservedRaceCorpus {
  const c = characterTemplates.find(c => c.name.includes("Taiki Shuttle"))!;
  const runners = [1,2].map(i => ({
    id: "horse-"+i, name: c.name, cardId: c.cardId, characterId: c.characterId, characterName: c.name,
    outfitTitle:c.outfitTitle, variant:c.variant, buildName:"Unit test "+i,
    stats:{speed:1000,stamina:850,power:1000,guts:800,wit:800},aptitudes:c.aptitudes,
    strategy:"pace" as const,mood:"normal" as const,uniqueSkillId:c.uniqueSkillId,uniqueSkillLevel:3,
    skillIds:[],gateBlock:i,popularityRank:i,
  }));
  return {schemaVersion:1,kind:"observed-game-races",fixtures:[{
    id:"unit-test-field",split:"holdout",
    provenance:{kind:"manual-game-log",sourceUrl:"https://example.invalid/unit-test",sourceDescription:"synthetic schema exercise",region:"global",event:"Unit test, not game data",observedOn:"2026-12-01",clientVersion:"test-only",selectionNotes:"Synthetic test row only"},
    setup:{trackId:"gt-10504",weather:"sunny",groundCondition:"firm",season:"spring",grade:100,teams:[],runners},
    observations:[
      {sourceRecordId:"unit-1",placements:[{runnerId:runners[0]!.id,place:1,finishTimeSeconds:95},{runnerId:runners[1]!.id,place:2,finishTimeSeconds:96}],activatedSkills:[{runnerId:runners[0]!.id,skillId:c.uniqueSkillId}]},
      {sourceRecordId:"unit-2",placements:[{runnerId:runners[1]!.id,place:1,finishTimeSeconds:94},{runnerId:runners[0]!.id,place:2,finishTimeSeconds:96}]},
    ],
  }]};
}

describe("observed race validation schema",()=>{
  it("accepts a complete set of ordinary race inputs and observed results",()=>{
    const c=testCorpus();
    expect(parseObservedRaceCorpus(c,catalog)).toEqual(c);
  });
  it("fails closed on blank/unsupported/invalid provenance and unknown historical date absent a pinned source",()=>{
    const c=testCorpus();
    expect(()=>parseObservedRaceCorpus({...c,fixtures:[]},catalog)).toThrow(/no observed races/);
    expect(()=>parseObservedRaceCorpus({...c,kind:"synthetic"},catalog)).toThrow(/observed-game-races/);
    c.fixtures[0]!.provenance.observedOn=null;
    expect(()=>parseObservedRaceCorpus(c,catalog)).toThrow(/publishedOn/);
    c.fixtures[0]!.provenance.publishedOn="2026-12-19";
    c.fixtures[0]!.provenance.sourceRevision="test-snapshot";
    expect(parseObservedRaceCorpus(c,catalog)).toEqual(c);
    c.fixtures[0]!.provenance.sourceUrl="file:///tmp/not-evidence";
    expect(()=>parseObservedRaceCorpus(c,catalog)).toThrow(/HTTP/);
  });
  it("refuses partial race fields, generated competitors, absent metadata, and unknown equipped skills",()=>{
    const c=testCorpus(), f=c.fixtures[0]!;
    f.setup.runners[0]!.skillIds=["gt-unrecognized"];
    expect(()=>parseObservedRaceCorpus(c,catalog)).toThrow(/absent from v4/);
    f.setup.runners[0]!.skillIds=[];
    f.setup.runners[0]!.id="generated-opponent-abc";
    expect(()=>parseObservedRaceCorpus(c,catalog)).toThrow(/generated opponents/);
    f.setup.runners[0]!.id="horse-1";
    delete (f.setup.runners[0] as Partial<typeof f.setup.runners[number]>).gateBlock;
    expect(()=>parseObservedRaceCorpus(c,catalog)).toThrow(/gateBlock/);
    f.setup.runners[0]!.gateBlock=1;
    f.observations[0]!.placements.pop();
    expect(()=>parseObservedRaceCorpus(c,catalog)).toThrow(/every entrant/);
  });
  it("does not infer an observed finish time or complete activation log, and rejects inconsistent observations",()=>{
    const c=testCorpus(), f=c.fixtures[0]!;
    delete f.observations[0]!.placements[0]!.finishTimeSeconds;
    expect(()=>parseObservedRaceCorpus(c,catalog)).toThrow(/all entrant times or none/);
    delete f.observations[0]!.placements[1]!.finishTimeSeconds;
    f.observations[0]!.winnerTimeSeconds=95;
    expect(parseObservedRaceCorpus(c,catalog)).toEqual(c);
    f.observations[0]!.activatedSkills!.push({runnerId:"horse-2",skillId:"gt-missing"});
    expect(()=>parseObservedRaceCorpus(c,catalog)).toThrow(/unequipped/);
  });
  it("rejects duplicate observation IDs across fixtures so repeated records cannot inflate sample sizes",()=>{
    const c=testCorpus();
    c.fixtures.push({...structuredClone(c.fixtures[0]!),id:"other-field",split:"calibration"});
    expect(()=>parseObservedRaceCorpus(c,catalog)).toThrow(/observation source URL\/record pairs.*duplicates/);
  });
});

describe("stochastic comparison against explicit observations",()=>{
  it("uses predetermined seeds, correct observed denominators, and proper multiclass scores",()=>{
    const f=testCorpus().fixtures[0]!;
    const calls: RaceSetup[]=[];
    const fake = { ...getRaceEngine("v4"), simulateRace: vi.fn((setup:RaceSetup)=>{
      calls.push(setup);
      return {seed:setup.seed,tickSeconds:.5,warnings:[],timeline:[],runners:[],
        placements:[{runnerId:"horse-1",runnerName:"a",place:1,finishTime:95},{runnerId:"horse-2",runnerName:"b",place:2,finishTime:97}],
        skillEvents:[{runnerId:"horse-1",skillId:f.setup.runners[0]!.uniqueSkillId,skillName:"Unique",second:50,message:"",source:"global"}],
      } as RaceResult;
    })} as RaceEngine;
    const r=compareObservedFixture(f,catalog,3,"unit-seeds",fake);
    expect(calls.map(c=>c.seed)).toEqual([1,2,3].map(i=>`observed-validation:v1:unit-seeds:unit-test-field:${i}`));
    expect(calls.every(c=>JSON.stringify(c.runners)===JSON.stringify(f.setup.runners))).toBe(true);
    expect(r.runners[0]!.win.observed).toMatchObject({samples:2,successes:1,rate:.5});
    expect(r.runners[0]!.win.simulated).toMatchObject({samples:3,successes:3,rate:1});
    expect(r.runners[0]!.activation[0]!.observed).toMatchObject({samples:1,successes:1,rate:1});
    expect(r.meanAbsolutePlaceError).toBe(.5);
    expect(r.meanPlacementTotalVariation).toBe(.5);
    expect(r.winnerTime.meanError).toBe(.5);
    expect(r.winnerBrier).toBeCloseTo(.78125);
    expect(r.winnerLogLoss).toBeCloseTo((-Math.log(.875)-Math.log(.125))/2);
    const summary=summarizeObservedComparisons([r]);
    expect(summary.observedRaces).toBe(2);
    expect(summary.observedWinnerTimes).toBe(2);
    expect(summary.meanAbsoluteWinnerTimeErrorSeconds).toBe(.5);
  });
  it("reports absent activation/time observations as unmeasured, not zero",()=>{
    const f=testCorpus().fixtures[0]!;
    for(const o of f.observations) {
      delete o.activatedSkills;
      for(const p of o.placements) delete p.finishTimeSeconds;
    }
    const r=compareObservedFixture(f,catalog,2,"v4-actual-engine");
    expect(r.simulatedRaces).toBe(2);
    expect(r.observedCompleteActivationLogs).toBe(0);
    expect(r.runners[0]!.activation).toEqual([]);
    expect(r.winnerTime.observed).toBeNull();
    expect(r.winnerTime.absoluteMeanError).toBeNull();
    expect(summarizeObservedComparisons([r]).meanAbsoluteWinnerTimeErrorSeconds).toBeNull();
  });
  it("uses finite-sample Wilson intervals rather than claiming certainty after one race",()=>{
    const one=wilson95(1,1), zero=wilson95(0,1);
    expect(one[0]).toBeCloseTo(.2065,3);
    expect(one[1]).toBeCloseTo(1);
    expect(zero[0]).toBeCloseTo(0);
    expect(zero[1]).toBeCloseTo(.7935,3);
    expect(()=>wilson95(0,0)).toThrow();
    expect(()=>summarizeObservedComparisons([])).toThrow(/No observed fixtures/);
  });
});
