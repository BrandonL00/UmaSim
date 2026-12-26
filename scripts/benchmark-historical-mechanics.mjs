// Legacy JP empirical checks, separate from current Global end-to-end validation.
// Counts are measured game observations published by the named experimenters.
import { createServer } from "vite";
const server = await createServer({ configFile:false, logLevel:"error", server:{middlewareMode:true}, appType:"custom" });
try {
  const {wilson95}=await server.ssrLoadModule("/src/validation/observedRaces.ts");
  const {calculateRushProbability}=await server.ssrLoadModule("/src/domain/race/engines/v4/rush.ts");
  const {calculateSkillActivationChance}=await server.ssrLoadModule("/src/domain/race/engines/v4/skillActivation.ts");
  const {createRaceRuntimeState}=await server.ssrLoadModule("/src/domain/race/engines/v4/engineState.ts");
  const {createV4GlobalSkillEngineMap}=await server.ssrLoadModule("/src/domain/race/engines/v4/skillMetadata.ts");
  const {defaultRaceTuning}=await server.ssrLoadModule("/src/domain/race/engines/v4/tuning.ts");
  const {catalog}=await server.ssrLoadModule("/src/data/catalog.ts");
  const {characterTemplates}=await server.ssrLoadModule("/src/data/characters.ts");
  const track=catalog.tracks.find(t=>t.id==="gt-10504"), card=characterTemplates.find(c=>c.name.includes("Taiki Shuttle"));
  const model=createV4GlobalSkillEngineMap();
  // Test the actual engine's isBadStart flag at race initialization; the neutral
  // build has no start-modifying skills. Do not infer late starts from frame speeds.
  const base={id:"neutral-mechanics-probe",name:card.name,characterId:card.characterId,cardId:card.cardId,characterName:card.name,outfitTitle:card.outfitTitle,variant:card.variant,buildName:"Synthetic mechanics probe",
    stats:{speed:1000,stamina:1000,power:1000,guts:1000,wit:600},
    aptitudes:{...card.aptitudes,strategy:{...card.aptitudes.strategy,pace:"A"}},strategy:"pace",mood:"normal",
    skillIds:[],uniqueSkillId:card.uniqueSkillId,uniqueSkillLevel:1};
  const setup={trackId:track.id,weather:"sunny",groundCondition:"firm",season:"spring",grade:100,runners:[base]};
  const lateSamples=16384;
  let lateStarts=0;
  for(let i=0;i<lateSamples;i++){
    const runner=createRaceRuntimeState({...setup,seed:"legacy-mechanic-probe:"+(i<4096?String(i):Math.floor(i/4096)+":"+i%4096)},track,catalog.skills,model,defaultRaceTuning).runners[0];
    if (runner.isBadStart) lateStarts++;
  }
  const lateRate=lateStarts/lateSamples;
  const gwith=[[203,11,12],[296,10,10],[401,9,9],[497,11,8],[607,10,8],[706,11,6],[803,11,6],[908,10,6],[1001,9,5],[1109,10,5],[1200,10,4]];
  const studies=[
    {id:"gamewith-focus",source:"https://gamewith.jp/uma-musume/article/show/289802",publishedUpdate:"2021-08-04",metric:"Focus activation",assumption:"Source explicitly normal mood and A strategy; start-position eligibility is unconditional, observed activation tests Wit roll.",samples:100,
      rows:[[31,15],[100,20],[200,56],[309,73],[400,80],[494,83],[607,90],[704,83],[800,83],[904,89],[1007,90],[1092,93],[1200,88]], predict:calculateSkillActivationChance},
    {id:"gamewith-late-start",source:"https://gamewith.jp/uma-musume/article/show/288739",publishedUpdate:"2021-08-04",metric:"late start",assumption:"Unmodified start delay; explicit simulated flag at initialization is independent of Wit.",samples:50,
      rows:gwith.map(([wit,start])=>[wit,start]),predict:()=>lateRate},
    {id:"game8-late-start",source:"https://game8.jp/umamusume/449808",publishedUpdate:"2025-11-21",metric:"late start",assumption:"Wit near target ±10; compare unmodified start delay.",samples:300,
      rows:[[300,57],[600,62],[900,66],[1200,61]],predict:()=>lateRate},
    {id:"gamewith-rush",source:"https://gamewith.jp/uma-musume/article/show/288739",publishedUpdate:"2021-08-04",metric:"rush",assumption:"Source does not provide exact mood/strategy aptitude/passives; model prediction assumes normal/A, no rush modifiers and scheduled rush reached.",samples:50,
      rows:gwith.map(([wit,,rush])=>[wit,rush]),predict:wit=>calculateRushProbability(wit,"normal","A")},
    {id:"kamigame-rush",source:"https://kamigame.jp/umamusume/page/146421040858324682.html",publishedUpdate:"2024-04-08",metric:"rush",assumption:"Source does not provide full inputs; model prediction assumes normal/A, no rush modifiers and scheduled rush reached.",samples:50,
      rows:[[300,8],[450,6],[600,4],[800,3],[1000,2],[1200,5]],predict:wit=>calculateRushProbability(wit,"normal","A")},
    {id:"kamigame-skill",source:"https://kamigame.jp/umamusume/page/146421040858324682.html",publishedUpdate:"2024-04-08",metric:"skill activation",assumption:"Source does not specify skill or trigger eligibility; compare roll chance under normal mood as a rough plausibility check only.",samples:50,
      rows:[[600,39],[900,46],[1200,48]],predict:calculateSkillActivationChance},
  ];
  const results=studies.map(({predict,rows,...study})=>{
    const comparisons=rows.map(([wit,successes])=>{
      const observed=successes/study.samples,predicted=predict(wit),observed95=wilson95(successes,study.samples);
      return {wit,successes,observed,predicted,observed95,absoluteError:Math.abs(observed-predicted),withinObserved95:predicted>=observed95[0]&&predicted<=observed95[1]};
    });
    return {...study,cohorts:comparisons.length,observations:study.samples*comparisons.length,
      meanAbsoluteRateError:comparisons.reduce((s,r)=>s+r.absoluteError,0)/comparisons.length,
      cohortsWithinObserved95:comparisons.filter(r=>r.withinObserved95).length,comparisons};
  });
  console.log(JSON.stringify({kind:"historical-JP-mechanics-plausibility",engine:"v4",lateStartProbe:{samples:lateSamples,successes:lateStarts,rate:lateRate,interval95:wilson95(lateStarts,lateSamples)},
    caveat:"These are legacy Japanese experiments, not current Global engine parity. Each published cohort's confidence interval is illustrative under independent Bernoulli trials; actual correlation and unreported build inputs are unknown.",
    results},null,2));
}finally{await server.close();}
