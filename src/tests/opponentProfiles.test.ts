import { describe, expect, it } from "vitest";
import { catalog } from "../data/catalog";
import { characterTemplates } from "../data/characters";
import { generateOpponents, isGeneratedOpponent } from "../data/generatedOpponents";
import { cm22RoomSample, getCMOpponentProfile, profileStatCaps, profileStats } from "../data/opponentProfiles";
import { createGlobalSkillEngineMap, globalSkillOptions } from "../data/skills";
import { defaultRaceEngine } from "../domain/race/engineRegistry";
import { resolveActiveSkillIds } from "../domain/skills/selection";
import { createSeededRandom } from "../domain/race/engines/v3/random";
import type { Strategy, RunnerBuild, StatKey } from "../domain/uma/types";

const dirt = catalog.tracks.find(t=>t.id==="gt-10611")!;
const medium = catalog.tracks.find(t=>t.id==="gt-10504")!;
const long = catalog.tracks.find(t=>t.venue==="Kyoto"&&t.distanceMeters===3200&&t.surface==="turf")!;
const sample = {track:dirt,season:"winter",weather:"snowy",groundCondition:"soft",count:9,seed:"cm22",cmEventId:22,strength:"cm-profile"} as const;
const pisces = {track:medium,season:"spring",weather:"sunny",groundCondition:"firm",count:9,seed:"cm23",cmEventId:23,strength:"cm-profile"} as const;
const skillMap=createGlobalSkillEngineMap();
const styles:Strategy[]=["front","pace","late","end"];
const average=(xs:number[])=>xs.reduce((n,v)=>n+v,0)/xs.length;
const active=(r:RunnerBuild)=>resolveActiveSkillIds(r.skillIds,globalSkillOptions);

describe("course-specific CM opponent profiles",()=>{
  it("only labels a matching CM22 course and conditions as observed, and other courses as estimates",()=>{
    expect(getCMOpponentProfile(sample).evidence).toBe("room-sample");
    expect(getCMOpponentProfile({...sample,weather:"sunny"}).evidence).toBe("guide");
    expect(getCMOpponentProfile({...sample,cmEventId:10}).evidence).toBe("guide");
    expect(getCMOpponentProfile({...sample,cmEventId:undefined}).evidence).toBe("guide");
    expect(getCMOpponentProfile(pisces).id).toBe("cm23-guide");
    expect(getCMOpponentProfile({...pisces,cmEventId:12}).id).toBe("course-guide");
    expect(getCMOpponentProfile({...pisces,track:long,cmEventId:24}).id).toBe("cm24-guide");
  });
  it("is deterministic, never depends on personal stats, and preserves entrant inputs and unique IDs",()=>{
    const personal=catalog.runners[0];
    const a=generateOpponents({...sample,selectedRunners:[personal]});
    const b=generateOpponents({...sample,selectedRunners:[{...personal,stats:{speed:1,stamina:1,power:1,guts:1,wit:1}}]});
    expect(a).toEqual(b);
    expect(a).not.toEqual(generateOpponents({...sample,seed:"different"}));
    expect(a).toHaveLength(9);
    expect(new Set(a.map(r=>r.id)).size).toBe(9);
    expect(a.every(isGeneratedOpponent)).toBe(true);
    const before=JSON.stringify(a);
    const c=generateOpponents({...sample,selectedRunners:a});
    expect(c.every(r=>!a.some(old=>old.id===r.id))).toBe(true);
    expect(JSON.stringify(a)).toEqual(before);
  });
  it("samples the historical band's marginal distributions without inventing independent measured builds",()=>{
    const profile=getCMOpponentProfile(sample);
    const random=createSeededRandom("stat-marginals");
    const stats=Array.from({length:10000},()=>profileStats(profile,"ace","front",random));
    for(const key of Object.keys(cm22RoomSample.statBands) as StatKey[]){
      const bands=cm22RoomSample.statBands[key];
      for(const [min,max,count] of bands){
        const actual=stats.filter(s=>s[key]>=min&&s[key]<=max).length/stats.length;
        expect(Math.abs(actual-count/cm22RoomSample.aces)).toBeLessThan(.025);
      }
    }
    const lower=stats.filter(s=>s.speed<1500), upper=stats.filter(s=>s.speed>=1600);
    expect(average(upper.map(s=>s.power))).toBeGreaterThan(average(lower.map(s=>s.power))+50);
    expect(Math.max(...stats.map(s=>s.speed))).toBeGreaterThan(1600); // documented lineage uncaps
  });
  it("generates legal course-aware aces, dedicated debuffers and source-released runaways",()=>{
    const fields=[...Array.from({length:10},(_,i)=>generateOpponents({...sample,seed:"hist:"+i})),
      ...Array.from({length:5},(_,i)=>generateOpponents({...pisces,seed:"gm:"+i}))].flat();
    expect(fields.length).toBe(135);
    const debuffers=fields.filter(r=>r.buildName==="CM Debuffer");
    expect(debuffers.length).toBeGreaterThan(10);
    expect(fields.some(r=>r.buildName==="CM Runaway")).toBe(true);
    for(const [opts,rows] of [[sample,fields.slice(0,90)],[pisces,fields.slice(90)]] as const){
      const profile=getCMOpponentProfile(opts);
      const caps=profileStatCaps(profile);
      for(const r of rows){
        const role=r.buildName;
        const card=characterTemplates.find(c=>c.cardId===r.cardId)!;
        expect(card.releaseGlobal<=profile.releaseCutoff!).toBe(true);
        expect(r.uniqueSkillId).toBe(card.uniqueSkillId);
        for(const key of Object.keys(caps) as StatKey[]){
          expect(r.stats[key]).toBeLessThanOrEqual(caps[key]);
          expect(r.stats[key]).toBeGreaterThan(100);
        }
        const equipped=active(r);
        expect(new Set(r.skillIds).size).toBe(r.skillIds.length);
        const skills=equipped.map(id=>skillMap.get(id)!);
        expect(skills.every(skill=>skill?.availability.globalReleased && defaultRaceEngine.canModelGlobalSkill(skill))).toBe(true);
        if(role==="CM Debuffer"){
          // Do not turn an invalidly named weak ace into a debuffer.
          expect(skills.filter(skill=>skill.tags.includes("dbf")).length).toBeGreaterThanOrEqual(3);
        }else{
          expect(["A","S"]).toContain(r.aptitudes.distance[opts.track.distanceCategory]);
          expect(["A","S"]).toContain(r.aptitudes.surface[opts.track.surface]);
          expect(skills.some(skill=>skill.tags.includes("dbf"))).toBe(false);
        }
        for(const id of r.skillIds){
          const skill=skillMap.get(id)!;
          expect((globalSkillOptions.find(s=>s.id===id)?.prerequisiteIds??[]).every(required=>r.skillIds.includes(required))).toBe(true);
          if(skill.rarity==="rare" && id!=="gt-202051")expect([...card.innateSkillIds,...card.awakeningSkillIds]).toContain(id);
          if(opts.track.distanceCategory==="mile"){
            if (skill.tags.includes("med")) expect(skill.tags).toContain("mil");
            expect(["gt-201151","gt-201152","gt-201161","gt-201162"]).not.toContain(id);
          }
        }
        if(role==="CM Runaway"){
          expect(r.strategy).toBe("front");
          expect([100201,106401,106501,106601]).toContain(r.cardId);
          expect(r.skillIds).toContain("gt-202051");
        }
      }
    }
  });
  it("reproduces plausible role/style mixture in 1,080 complete generated runner builds",()=>{
    // 120 full room allocations; no race result informs generation.
    const runners=Array.from({length:120},(_,i)=>generateOpponents({...sample,seed:"distribution-"+i})).flat();
    expect(runners).toHaveLength(1080);
    const aces=runners.filter(r=>r.buildName!=="CM Debuffer");
    const debuffers=runners.filter(r=>r.buildName==="CM Debuffer");
    const profile=getCMOpponentProfile(sample);
    const compare=(rows:RunnerBuild[],weights:Record<Strategy,number>,tolerance:number)=>{
      const sum=Object.values(weights).reduce((n,v)=>n+v,0);
      for(const strategy of styles)expect(Math.abs(rows.filter(r=>r.strategy===strategy).length/rows.length-weights[strategy]/sum)).toBeLessThan(tolerance);
    };
    expect(Math.abs(debuffers.length/runners.length-profile.debufferRate)).toBeLessThan(.04);
    compare(aces,profile.aceStyle,.05);compare(debuffers,profile.debufferStyle,.08);
    for(const key of Object.keys(cm22RoomSample.statBands) as StatKey[]){
      for(const [min,max,count] of cm22RoomSample.statBands[key]){
        const actual=aces.filter(r=>r.stats[key]>=min&&r.stats[key]<=max).length/aces.length;
        expect(Math.abs(actual-count/cm22RoomSample.aces)).toBeLessThan(.06);
      }
    }
    // Diversity is statistical, not a guarantee of identical historical room outcomes.
    expect(new Set(aces.map(r=>r.cardId)).size).toBeGreaterThan(12);
    expect(average(debuffers.map(r=>r.stats.speed))).toBeLessThan(average(aces.map(r=>r.stats.speed))*.6);
    expect(average(debuffers.map(r=>r.stats.wit))).toBeGreaterThan(900);
  },60000);
  it("sends materialized CM runners directly through v4 with finite outputs",()=>{
    for(const input of [sample,pisces,{...pisces,track:long,cmEventId:24}]){
      const runners=generateOpponents(input);
      const setup={seed:"cm-profile-engine",trackId:input.track.id,groundCondition:input.groundCondition,weather:input.weather,season:input.season,runners,grade:100};
      const race=defaultRaceEngine.simulateRace(setup,catalog);
      expect(race.placements).toHaveLength(runners.length);
      expect(race.placements.every(p=>Number.isFinite(p.finishTime)&&p.finishTime>0)).toBe(true);
      expect(race.skillEvents.length).toBeGreaterThan(0);
    }
  });
});
