// The benchmark exercises the real V4 entry point against a fixed synthetic field.
// It is NOT evidence of in-game performance; search and final seeds are separate.
import { createServer } from "vite";
const vite = await createServer({ configFile:false,logLevel:"error",server:{middlewareMode:true},appType:"custom" });
try {
  const {catalog} = await vite.ssrLoadModule("/src/data/catalog.ts");
  const {generateOpponents} = await vite.ssrLoadModule("/src/data/generatedOpponents.ts");
  const {optimizeStats,statTotal,thoroughStatOptimizationConfiguration} = await vite.ssrLoadModule("/src/domain/race/statOptimizer.ts");
  const {defaultRaceEngine} = await vite.ssrLoadModule("/src/domain/race/engineRegistry.ts");
  const courses = [
    { name:"medium",track:catalog.tracks.find(track=>track.id==="gt-10504"),stats:{speed:1110,stamina:1050,power:1080,guts:900,wit:850} },
    { name:"long",track:catalog.tracks.find(track=>track.surface==="turf"&&track.distanceMeters===3200),stats:{speed:1300,stamina:720,power:1250,guts:1000,wit:950} },
  ];
  for (const c of courses) {
    const use = process.argv.find(arg=>arg.startsWith("--case="));
    if (use && use!==`--case=${c.name}`) continue;
    const field = generateOpponents({track:c.track,count:9,seed:"optimizer-field:"+c.name,strength:"standard",season:"spring",weather:"sunny",groundCondition:"firm"});
    const source=field.find(r=>r.strategy==="pace")??field[0];
    const player={...source,id:"benchmark-personal",buildName:"Benchmark "+c.name,stats:c.stats};
    const setup={seed:"race-seed:"+c.name,trackId:c.track.id,groundCondition:"firm",weather:"sunny",season:"spring",grade:100,runners:[player,...field.filter(r=>r.id!==source.id)]};
    const start=performance.now();
    const result=await optimizeStats(setup,catalog,{runnerId:player.id,budget:statTotal(player.stats),...(process.argv.includes("--thorough")?thoroughStatOptimizationConfiguration:{})},{engine:defaultRaceEngine,yieldBetweenRaces:async()=>{}});
    console.log(JSON.stringify({case:c.name,engine:result.engineId,milliseconds:Math.round(performance.now()-start),search:result.search.evaluated,totalRaces:result.search.totalRaces,baseline:result.baseline,candidate:result.candidate,comparison:result.comparison}));
  }
} finally {await vite.close();}
