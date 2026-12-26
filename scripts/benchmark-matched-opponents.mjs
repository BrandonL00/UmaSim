// Compare synthetic fixed fields on disjoint held-out seeds, not in-game odds.
import { createServer } from "vite";
import { execFileSync } from "node:child_process";
import { writeFileSync, unlinkSync } from "node:fs";
const legacyFile="src/data/generatedOpponentsLegacy.ts";
const baseline="73ebf0c1da75b5ee8a772223807d40b71f3b664c";
let legacyCreated=false;
const n=Number(process.argv[2]??25);
if(!Number.isInteger(n)||n<1||n>100)throw new Error("Use 1–100 held-out races");
const vite=await createServer({configFile:false,logLevel:"error",server:{middlewareMode:true},appType:"custom"});
try{
 const {catalog}=await vite.ssrLoadModule("/src/data/catalog.ts");
 const {generateOpponents,opponentStatTarget}=await vite.ssrLoadModule("/src/data/generatedOpponents.ts");
 const {calibrateMatchedField}=await vite.ssrLoadModule("/src/data/matchedOpponentCalibration.ts");
 const {defaultRaceEngine}=await vite.ssrLoadModule("/src/domain/race/engineRegistry.ts");
 let legacy;
 if(process.argv.includes("--legacy")) {
   writeFileSync(legacyFile,execFileSync("git",["show",baseline+":src/data/generatedOpponents.ts"]),{flag:"wx"});
   legacyCreated=true;
   legacy=(await vite.ssrLoadModule("/"+legacyFile)).generateOpponents;
 }
 const {characterTemplates}=await vite.ssrLoadModule("/src/data/characters.ts");
 const byCard=id=>characterTemplates.find(c=>c.cardId===id);
 const cm=catalog.tracks.find(t=>t.id==="gt-10504");
 const sprint=catalog.tracks.find(t=>t.surface==="turf"&&t.distanceCategory==="sprint");
 const long=catalog.tracks.find(t=>t.surface==="turf"&&t.distanceMeters===3200);
 const dirt=catalog.tracks.find(t=>t.surface==="dirt"&&t.distanceCategory==="mile");
 const ace=(track,cardId,strategy,stats,id,skills=[])=>{
   const c=byCard(cardId);
   return {id,name:c.name,cardId:c.cardId,characterId:c.characterId,characterName:c.name,outfitTitle:c.outfitTitle,variant:c.variant,buildName:id,strategy,mood:"normal",uniqueSkillId:c.uniqueSkillId,uniqueSkillLevel:4,stats,aptitudes:{...c.aptitudes,surface:{...c.aptitudes.surface,[track.surface]:"A"},distance:{...c.aptitudes.distance,[track.distanceCategory]:"S"},strategy:{...c.aptitudes.strategy,[strategy]:"A"}},skillIds:skills};
 };
 const pace=ace(cm,100301,"pace",{speed:1500,stamina:850,power:1250,guts:780,wit:1180},"guide-pace",["900101","200012","200172","200351","200352","200722","201102","201112","201312","201322","201902","200362","201591"].map(id=>"gt-"+id));
 const front=ace(cm,106802,"front",{speed:1490,stamina:850,power:1230,guts:850,wit:1150},"guide-front",["201252","201242","201312","201322","200012","200722","200172","200362","201591","200351","200352"].map(id=>"gt-"+id));
 const weaker={...catalog.runners[0],id:"older-pace",buildName:"older-pace",mood:"normal"};
 // Additional held-out course archetypes, constructed from course-specific guide targets.
 function sample(track,id,style,scale){
   const r=generateOpponents({track,count:8,seed:"build:"+id,strength:"standard",groundCondition:"firm",weather:"sunny",season:"spring"}).find(r=>r.strategy===style)??generateOpponents({track,count:1,seed:"build:"+id,strength:"standard"})[0];
   return {...r,id,buildName:id,stats:Object.fromEntries(Object.entries(r.stats).map(([k,v])=>[k,Math.max(180,Math.round(v*scale))]))};
 }
 const cases=[
   {id:"medium-pace",track:cm,players:[pace]},
   {id:"medium-front",track:cm,players:[front]},
   {id:"medium-older",track:cm,players:[weaker]},
   {id:"medium-low",track:cm,players:[{...weaker,id:"low-pace",stats:{speed:420,stamina:440,power:410,guts:300,wit:350},skillIds:[]}]},
   {id:"medium-mixed",track:cm,players:[pace,front,weaker]},
   {id:"sprint",track:sprint,players:[sample(sprint,"sprint-pace","pace",.78)]},
   {id:"long",track:long,players:[sample(long,"long-end","end",.93)]},
   {id:"dirt",track:dirt,players:[sample(dirt,"dirt-front","front",.83)]},
 ];
 const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
 const median=xs=>{const a=[...xs].sort((a,b)=>a-b);return (a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2};
 const round=x=>Math.round(x*1000)/1000;
 function evaluate(setup,players,c){
   const ids=new Set(players.map(p=>p.id));
   const gaps=new Map(setup.runners.filter(r=>!ids.has(r.id)).map(r=>[r.id,[]]));
   let wins=0;const places=[];
   for(let i=0;i<n;i++){
     const race=defaultRaceEngine.simulateRace({...setup,seed:"heldout-match:"+c+":"+i},catalog);
     const player=race.placements.filter(p=>ids.has(p.runnerId));
     const ref=median(player.map(p=>p.finishTime));
     places.push(mean(player.map(p=>p.place)));
     wins+=Number(ids.has(race.placements[0].runnerId));
     for(const p of race.placements)if(gaps.has(p.runnerId))gaps.get(p.runnerId).push(p.finishTime-ref);
   }
   const averages=[...gaps.values()].map(mean);
   return {playerWins:wins,meanPlayerPlace:round(mean(places)),medianGap:round(median(averages)),meanAbsGap:round(mean(averages.map(Math.abs))),closeOpponents:averages.filter(x=>Math.abs(x)<1).length};
 }
 const results=[];
 for(const c of cases.filter(c=>!process.argv.some(a=>a.startsWith("--case="))||process.argv.includes("--case="+c.id))){
   const options={track:c.track,count:Math.min(9,c.track.laneCount??9)-c.players.length,seed:"matched-holdout:"+c.id,strength:"matched",selectedRunners:c.players,weather:"sunny",groundCondition:"firm",season:"spring"};
   if(legacy) for(const strength of ["standard","strong"]){
     if(JSON.stringify(legacy({...options,strength}))!==JSON.stringify(generateOpponents({...options,strength}))) throw new Error("Fixed mode changed: "+c.id+"/"+strength);
   }
   const field=generateOpponents(options);
   const base={seed:"unused",trackId:c.track.id,weather:"sunny",groundCondition:"firm",season:"spring",grade:100,runners:[...c.players,...field]};
   if(legacy){const old=legacy(options);const m=evaluate({...base,runners:[...c.players,...old]},c.players,c.id);results.push({case:c.id,mode:"old",...m});console.log(JSON.stringify(results.at(-1)));}
   results.push({case:c.id,mode:"candidate",...evaluate(base,c.players,c.id)});console.log(JSON.stringify(results.at(-1)));
   const start=performance.now();
   const calibrated=await calibrateMatchedField(base,catalog,c.track,new Set(field.map(r=>r.id)),options.seed,{yieldBetweenRaces:async()=>{}});
   const ms=performance.now()-start;
   results.push({case:c.id,mode:"calibrated",...evaluate({...base,runners:calibrated.runners},c.players,c.id),pilotRaces:calibrated.report.pilotRaces,pilotMs:Math.round(ms),pilotStatus:calibrated.report.status,checkMedianGap:round(calibrated.report.medianGapSeconds),checkRaces:calibrated.report.checkRaces});console.log(JSON.stringify(results.at(-1)));
 }
 console.table(results);
}finally{await vite.close();if(legacyCreated)unlinkSync(legacyFile);}
