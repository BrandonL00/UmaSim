// Synthetic, repeatable 9-entrant comparison; this is not game outcome validation.
import { createServer } from "vite";
const sampleCount=Number(process.argv[2]||100);
if (!Number.isInteger(sampleCount)||sampleCount<1||sampleCount>500) throw Error("Samples must be 1–500");
const selectedVersions=(process.argv[3]||"v3,v4").split(",");
// Keep generated opponents tied to the V3 modeled-skill set even as the
// default engine grows coverage; both engines must get exactly the same field.
process.env.VITE_RACE_ENGINE = "v3";
const vite=await createServer({configFile:false,logLevel:"error",server:{middlewareMode:true},appType:"custom"});
try{
 const {generateOpponents}=await vite.ssrLoadModule("/src/data/generatedOpponents.ts");
 const {characterTemplates}=await vite.ssrLoadModule("/src/data/characters.ts");
 const {catalog}=await vite.ssrLoadModule("/src/data/catalog.ts");
 const {createGlobalSkillEngineMap,globalSkillOptions,unmodeledSourceSkillOptions}=await vite.ssrLoadModule("/src/data/skills.ts");
 const {resolveActiveSkillIds}=await vite.ssrLoadModule("/src/domain/skills/selection.ts");
 const {removeActiveSkill}=await vite.ssrLoadModule("/src/domain/race/skillImpact.ts");
 const {getRaceEngine}=await vite.ssrLoadModule("/src/domain/race/engineRegistry.ts");
 const skillMap=createGlobalSkillEngineMap();
 const targetId="gt-201252";
 const card=characterTemplates.find(c=>c.cardId===106802);
 const track=catalog.tracks.find(t=>t.id==="gt-10504");
 if(!card||!track)throw Error("Missing fixtures");
 const skillNames=["Front Runner Corners ○","Front Runner Straightaways ○","Medium Corners ○","Medium Straightaways ○","Groundwork","Focus","Concentration","Early Lead","Swinging Maestro","Professor of Curvature","Angling and Scheming","Playtime's Over!","Escape Artist","Tail Held High","Auspicious Beginnings","Fast-Paced"];
 const ids=skillNames.map(name=>[...skillMap].find(([id,s])=>s.name===name)?.[0]).filter(Boolean);
 // Leave the treatment at the beginning, before later random profiles.
 const ace={id:"paired-ace",name:"White Kitasan",characterName:card.name,cardId:card.cardId,characterId:card.characterId,outfitTitle:card.outfitTitle,variant:card.variant,buildName:"Synthetic front",strategy:"front",mood:"normal",uniqueSkillId:card.uniqueSkillId,uniqueSkillLevel:4,stats:{speed:1490,stamina:850,power:1230,guts:850,wit:1150},aptitudes:{...card.aptitudes,distance:{...card.aptitudes.distance,medium:"S"}},skillIds:ids};
 console.log("Kitasan active skills:",resolveActiveSkillIds([ace.uniqueSkillId,...ace.skillIds],globalSkillOptions).map(id=>skillMap.get(id)?.name||id).join(" · "));
 const summaries=[];
 for(const fieldId of ["cm23-front-a","cm23-front-b","cm23-front-c"]){
  const setup={seed:"",trackId:track.id,groundCondition:"firm",weather:"sunny",season:"spring",runners:[ace,...generateOpponents({track,seed:fieldId,count:8,groundCondition:"firm",weather:"sunny",season:"spring",strength:"standard",selectedRunners:[ace]})]};
  const ablated=removeActiveSkill(setup,ace.id,targetId,[...catalog.skills,...globalSkillOptions,...unmodeledSourceSkillOptions]);
  for(const version of selectedVersions){
   const engine=getRaceEngine(version);
   const started=performance.now();
   let winsWith=0,winsWithout=0,gained=0,lost=0,seconds=0,activated=0,missPerturbed=0;
   let outcomeExamples=[];
   const blockMetrics=[];
   for(let i=1;i<=sampleCount;i++){
    const seed=fieldId+"::analysis-"+i;
    const a=engine.simulateRace({...setup,seed},catalog,{debugSkills:true});
    const b=engine.simulateRace({...ablated,seed},catalog,{debugSkills:true});
    const ap=a.placements.find(r=>r.runnerId===ace.id);const bp=b.placements.find(r=>r.runnerId===ace.id);
    const proc=a.skillEvents.some(e=>e.runnerId===ace.id&&e.skillId===targetId);
    activated+=+proc;winsWith+=+(ap.place===1);winsWithout+=+(bp.place===1);gained+=+(ap.place===1&&bp.place!==1);lost+=+(ap.place!==1&&bp.place===1);seconds+=bp.finishTime-ap.finishTime;
    const perturbed=a.placements.some((v,j)=>v.runnerId!==b.placements[j]?.runnerId||v.finishTime!==b.placements[j]?.finishTime);
    if(!proc&&perturbed)missPerturbed++;
    if((!proc&&perturbed||ap.place!==1&&bp.place===1)&&outcomeExamples.length<5){
     const ad=a.skillDebug.find(d=>d.runnerId===ace.id&&d.skillId===targetId);
     const initialA=a.timeline[0]?.runners.find(r=>r.runnerId===ace.id);const initialB=b.timeline[0]?.runners.find(r=>r.runnerId===ace.id);
     outcomeExamples.push({seed,proc,withPlace:ap.place,withoutPlace:bp.place,withTime:ap.finishTime,withoutTime:bp.finishTime,reason:ad?.reason,firstTickWith:initialA?.distanceMeters,firstTickWithout:initialB?.distanceMeters});
    }
    if(i%25===0||i===sampleCount)blockMetrics.push({n:i,pp:100*(winsWith-winsWithout)/i});
   }
   const report={field:fieldId,version,n:sampleCount,winsWith,winsWithout,gained,lost,winDeltaPp:100*(winsWith-winsWithout)/sampleCount,timeSaved:Math.round(seconds/sampleCount*10000)/10000,activated,missPerturbed,elapsedMs:Math.round(performance.now()-started),blockMetrics,outcomeExamples};
   summaries.push(report);console.log(JSON.stringify(report));
  }
 }
 console.log("Summary:");console.table(summaries.map(({outcomeExamples,blockMetrics,...rest})=>rest));
}finally{await vite.close();}
