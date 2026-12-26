// Synthetic mechanics audit, not independent game validation.
// Run node scripts/benchmark-v4-movement.mjs [pairs=30]
// In the final integrated branch, v4 includes all later v4 changes as well.
import { createServer } from "vite";
const n = Number(process.argv[2] ?? 30);
if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error("Provide 1–100 pairs.");
const vite = await createServer({configFile:false,logLevel:"error",server:{middlewareMode:true},appType:"custom"});
try {
  const { catalog } = await vite.ssrLoadModule("/src/data/catalog.ts");
  const { characterTemplates } = await vite.ssrLoadModule("/src/data/characters.ts");
  const { generateOpponents } = await vite.ssrLoadModule("/src/data/generatedOpponents.ts");
  const { simulateRace: v3 } = await vite.ssrLoadModule("/src/domain/race/engines/v3/simulateRace.ts");
  const { simulateRace: v4 } = await vite.ssrLoadModule("/src/domain/race/engines/v4/simulateRace.ts");
  const track = catalog.tracks.find(track=>track.id==="gt-10504");
  if (!track) throw new Error("Missing CM23 course");
  const testedSkill = "gt-201252";
  const makeFront=(cardId,id,adjust=0)=> {
    const card = characterTemplates.find(c=>c.cardId===cardId);
    const {characterId,name,outfitTitle,variant,aptitudes,uniqueSkillId} = card;
    return {id,cardId,characterId,name,characterName:name,outfitTitle,variant,
      buildName:"Synthetic front audit",strategy:"front",mood:"normal",uniqueSkillId,uniqueSkillLevel:4,
      aptitudes:{...aptitudes,distance:{...aptitudes.distance,medium:"S"},strategy:{...aptitudes.strategy,front:"A"}},
      stats:{speed:1480-adjust,stamina:900-adjust/2,power:1220-adjust,guts:950-adjust,wit:1180-adjust},
      skillIds:["gt-201601","gt-200432","gt-200532","gt-200541","gt-201242",testedSkill,"gt-201522","gt-200351","gt-200352","gt-201112"],
    };
  };
  const ace=makeFront(106802,"audit-kita");
  const opponents=(seed,count,selected)=>generateOpponents({track,seed,count,groundCondition:"firm",weather:"sunny",season:"spring",strength:"standard",selectedRunners:selected});
  const frontA=makeFront(102001,"audit-seiun",20),frontB=makeFront(100401,"audit-maru",40);
  const scenarios=[
    {name:"mixed",runners:[ace,...opponents("audit-mixed",8,[ace])]},
    {name:"front-heavy",runners:[ace,frontA,frontB,...opponents("audit-heavy",6,[ace,frontA,frontB])]},
  ];
  const rows=[];
  const setupBase={trackId:track.id,groundCondition:"firm",weather:"sunny",season:"spring"};
  const avg=values=>values.reduce((a,b)=>a+b,0)/values.length;
  const rounded=value=>Math.round(value*1000)/1000;
  for(const scenario of scenarios) {
    for(const [engine,sim] of [["v3",v3],["v4",v4]]) {
      const time=[],hp=[],places=[],activation=[],w=[],wo=[],gain=[],earlyLead=[],leftAtLate=[],warnings=[];
      const t0=performance.now();
      for(let i=0;i<n;i++) {
        const seed = "audit-movement:"+scenario.name+":"+i;
        const setup={...setupBase, seed, runners:scenario.runners};
        const withSkill=sim(setup,catalog);
        const withoutSkill=sim({...setup,runners:[{...ace,skillIds:ace.skillIds.filter(id=>id!==testedSkill)},...scenario.runners.slice(1)]},catalog);
        const p=withSkill.placements.find(r=>r.runnerId===ace.id),q=withoutSkill.placements.find(r=>r.runnerId===ace.id);
        time.push(p.finishTime);hp.push(withSkill.runners.find(r=>r.runnerId===ace.id).remainingStamina);
        places.push(p.place);w.push(Number(p.place===1));wo.push(Number(q.place===1));gain.push(q.finishTime-p.finishTime);
        const t=withSkill.timeline.find(t=>t.runners.find(r=>r.runnerId===ace.id).distanceMeters>=track.distanceMeters*2/3);
        const target=t.runners.find(r=>r.runnerId===ace.id);
        earlyLead.push(target.distanceMeters-Math.max(...t.runners.filter(r=>r.runnerId!==ace.id).map(r=>r.distanceMeters)));
        leftAtLate.push(target.stamina);
        activation.push(Number(withSkill.skillEvents.some(e=>e.runnerId===ace.id&&e.skillId===testedSkill)));
        warnings.push(...withSkill.warnings.filter(w=>w.code==="max_time_reached"),...withoutSkill.warnings.filter(w=>w.code==="max_time_reached"));
      }
      rows.push({scenario:scenario.name,styles:scenario.runners.map(r=>r.strategy).join(","),engine,pairs:n,winsWith:w.reduce((a,b)=>a+b,0),winsWithout:wo.reduce((a,b)=>a+b,0),winDeltaPp:rounded((avg(w)-avg(wo))*100),meanTimeGain:rounded(avg(gain)),finishTime:rounded(avg(time)),remainingHp:rounded(avg(hp)),hpAtLate:rounded(avg(leftAtLate)),leadAtLate:rounded(avg(earlyLead)),meanPlace:rounded(avg(places)),activationPct:rounded(avg(activation)*100),cutoffWarnings:warnings.length,msPerRace:rounded((performance.now()-t0)/(2*n))});
    }
  }
  console.log("Synthetic CM23 mechanics + Front Runner Corners ○ removal (not a game accuracy claim)");
  console.table(rows);
  // Compare elapsed time & winner changes at 0.5s, 0.1s and actual 15Hz
  // over five seeds; changed random consumption in v3 and quantized timing
  // mean this is not a pure integration-error estimate.
  const scenario=scenarios[1];
  const tickRows=[];
  for(const [engine,sim] of [["v3",v3],["v4",v4]]) {
    const reference=Array.from({length:5},(_,i)=>sim({...setupBase,seed:"audit-tick-"+i,tickSeconds:1/15,runners:scenario.runners},catalog));
    for(const tickSeconds of [0.5,0.1,1/15]) {
      const t0=performance.now();
      const results=Array.from({length:5},(_,i)=>sim({...setupBase,seed:"audit-tick-"+i,tickSeconds,runners:scenario.runners},catalog));
      const errors=results.map((r,i)=>Math.abs(r.placements.find(p=>p.runnerId===ace.id).finishTime-reference[i].placements.find(p=>p.runnerId===ace.id).finishTime));
      tickRows.push({engine,tickSeconds,meanAbsTimeDifference:rounded(avg(errors)),sameWinner:results.filter((r,i)=>r.placements[0].runnerId===reference[i].placements[0].runnerId).length+"/5",msPerRace:rounded((performance.now()-t0)/5)});
    }
  }
  console.log("Five front-heavy CM23 seeds: sensitivity to tick (15Hz comparison, not game validation)");
  console.table(tickRows);
} finally {await vite.close()}
