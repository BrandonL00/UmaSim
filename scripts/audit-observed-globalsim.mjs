// Read only a pinned external capture checkout. Do not copy third-party capture data or simulator code.
// Factual conditions/results are translated independently; missing fields remain explicitly reported.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createServer } from "vite";

const revision = "e4dd353f369dbac0da5166e8525cc03e47518dd7";
const sourceBase = "https://github.com/daftuyda/GlobalSim/blob/" + revision;
const args = process.argv.slice(2);
const root = args.find(x => !x.startsWith("--"));
const flag = (name, fallback) => args.find(x => x.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const diagnostic = args.includes("--diagnostic");
const samples = Number(flag("samples", "0"));
const fieldSize = Number(flag("field-size", "0"));
const engineIds = flag("engines", "v4").split(",");
if (!root || !Number.isInteger(samples) || samples < 0 || samples > 1000 || !Number.isInteger(fieldSize) || fieldSize < 0 ||
  !engineIds.length || engineIds.some(e => !["v3", "v4"].includes(e)) || new Set(engineIds).size !== engineIds.length)
  throw new Error("Usage: node scripts/audit-observed-globalsim.mjs PINNED_CHECKOUT [--diagnostic] [--samples=8] [--field-size=9] [--engines=v3,v4] [--out=report.json]");
if (execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== revision)
  throw new Error("External checkout must be pinned to " + revision);
const strategyMap = { Nige: "front", Senkou: "pace", Sasi: "late", Oikomi: "end" };
const moodMap = { "-2": "awful", "-1": "bad", 0: "normal", 1: "good", 2: "great" };
const goingMap = { good: "firm", yielding: "good", soft: "soft", heavy: "heavy" };
const seasonMap = { spring: "spring", summer: "summer", autumn: "fall", winter: "winter", sakura: "cherryBlossom" };
// Current UmaSim catalog only interprets grade==100; other grades stay distinct.
// No exact gate/lane input exists in v4. Waku grouping below follows ordinary
// eight-post grouping: extra entrants occupy wider outside groups.
const gradeMap = { g1: 100, g2: 200, g3: 300, op: 400, debut: 700 };
function gateBlock(index, count) {
  if (!Number.isInteger(index) || index < 0 || index >= count) throw new Error("invalid gate index");
  const base = Math.floor(count / 8), remainder = count % 8;
  let start = 0;
  for (let block = 1; block <= 8; block++) {
    const n = count < 8 ? Number(block <= count) : base + Number(block > 8 - remainder);
    if (index < start + n) return block;
    start += n;
  }
  throw new Error("no gate block");
}
const dir = join(root, "tests/fixtures/accuracy");
const files = (await readdir(dir)).filter(name => name.endsWith(".json.gz")).sort();
if (!files.length) throw new Error("No external captures found.");
const server = await createServer({ configFile: false, logLevel: "error", server: { middlewareMode: true }, appType: "custom" });
try {
  const { catalog } = await server.ssrLoadModule("/src/data/catalog.ts");
  const { characterTemplates } = await server.ssrLoadModule("/src/data/characters.ts");
  const { createV4GlobalSkillEngineMap } = await server.ssrLoadModule("/src/domain/race/engines/v4/skillMetadata.ts");
  const { createGlobalSkillEngineMap } = await server.ssrLoadModule("/src/data/skills.ts");
  const { getRaceEngine } = await server.ssrLoadModule("/src/domain/race/engineRegistry.ts");
  const { compareObservedFixture, summarizeObservedComparisons, parseObservedRaceCorpus } = await server.ssrLoadModule("/src/validation/observedRaces.ts");
  const modelsByEngine = { v4: createV4GlobalSkillEngineMap(), v3: createGlobalSkillEngineMap() };
  const audit = [];
  const candidates = [];
  let duplicateSeeds = new Set();
  for (const file of files) {
    const raw = await readFile(join(dir, file));
    // Ensure local data bytes actually match immutable tracked source; reject working-tree edits.
    const blob = execFileSync("git", ["-C", root, "rev-parse", revision + ":tests/fixtures/accuracy/" + file], { encoding: "utf8" }).trim();
    const computed = createHash("sha1").update(`blob ${raw.length}\0`).update(raw).digest("hex");
    if (blob !== computed) throw new Error("External capture differs from pinned blob: " + file);
    const data = JSON.parse(gunzipSync(raw).toString("utf8"));
    const input = data.input, expected = data.expected;
    const horses = input.horses;
    const ids = horses.map((_, index) => "capture-entrant-" + (index + 1));
    const track = catalog.tracks.find(t => t.sourceCourseId === input.courseId);
    const reasons = [];
    if (!track || horses.length > (track.laneCount ?? 18)) reasons.push("course or field capacity unavailable");
    if (input.singleMode !== false) reasons.push("career singleMode adjustment unavailable");
    if (horses.some(h => h.teamRank !== 0 || h.teamId !== 0)) reasons.push("unmodeled team-rank adjustment or team assignment");
    if (!goingMap[input.groundCondition] || !seasonMap[input.season] || !gradeMap[input.grade] || !["sunny", "cloudy", "rainy", "snowy"].includes(input.weather))
      reasons.push("unknown race condition");
    if (duplicateSeeds.has(input.seed)) reasons.push("duplicate captured seed");
    duplicateSeeds.add(input.seed);
    if (expected.finish?.length !== horses.length || expected.finish.some(t => !Number.isFinite(t) || t <= 0) || new Set(expected.finish).size !== horses.length)
      reasons.push("missing, invalid or tied crossing times");
    if (horses.some(h => !strategyMap[h.strategy] || !moodMap[h.mood] ||
      ![h.distanceAptitude, h.surfaceAptitude, h.strategyAptitude].every(a => /^[GFEDCBAS]$/.test(a)) ||
      ![h.speed, h.stamina, h.power, h.guts, h.wisdom].every(x => Number.isInteger(x) && x > 0) ||
      !Number.isInteger(h.gateIndex) || h.gateIndex < 0 || h.gateIndex >= horses.length ||
      !Number.isInteger(h.popularity) || h.popularity < 1 || h.popularity > horses.length ||
      !Array.isArray(h.skills))) reasons.push("unknown race-relevant entrant inputs");
    if (new Set(horses.map(h=>h.gateIndex)).size !== horses.length || new Set(horses.map(h=>h.popularity)).size !== horses.length)
      reasons.push("duplicate gate or popularity");
    const owners = horses.map(h => h.skills.filter(s => s.isUnique));
    const cards = horses.map((h, i) => {
      if (owners[i].length !== 1) return null;
      const unique = "gt-" + owners[i][0].skillId;
      const matching = characterTemplates.filter(c => c.characterId === h.charaId && c.uniqueSkillCandidateIds.includes(unique));
      return matching.length === 1 ? matching[0] : null;
    });
    if (cards.some(card => !card)) reasons.push("ambiguous or missing card/owner unique");
    if (owners.some(o => o.length !== 1 || !Number.isInteger(o[0].level) || o[0].level<1 || o[0].level>6)) reasons.push("missing/invalid owner skill level");
    // V4 actual modeled map (includes supported source-only Spirit IDs).
    const allSkills = horses.flatMap(h=>h.skills.map(s=>"gt-"+s.skillId));
    const missingByEngine = Object.fromEntries(engineIds.map(engineId => {
      const model = modelsByEngine[engineId];
      const missing = allSkills.filter(id => !model.has(id));
      const counts = Object.fromEntries([...new Set(missing)].sort().map(id=>[id,missing.filter(x=>x===id).length]));
      return [engineId,{equipped:allSkills.length,omitted:missing.length,omittedIdCounts:counts}];
    }));
    const v4Missing = allSkills.filter(id => !modelsByEngine.v4.has(id));
    const capture = {
      file, sourceBlobSHA1:blob, horses:horses.length, courseId:input.courseId,
      observedDate:null, clientVersion:null, dataSignature:input.dataSignature ?? null,
      missingByEngine, v4MissingCount:v4Missing.length,
      v4MissingIdCounts:Object.fromEntries([...new Set(v4Missing)].sort().map(id=>[id,v4Missing.filter(x=>x===id).length])),
      nonSkillExclusions:reasons,
      // Source preserves race-relevant aptitudes only, exact gate order doesn't map to current v4 randomized grid.
      skillComplete:!v4Missing.length && !reasons.length,
      selectedForDiagnostic:(!fieldSize || horses.length===fieldSize) && !reasons.length && (diagnostic || !v4Missing.length),
    };
    audit.push(capture);
    if (capture.selectedForDiagnostic) candidates.push({data,capture,cards,owners,ids,track});
  }
  function totals(id) {
    const rows = audit.map(a=>a.missingByEngine[id]);
    const counts = {};
    for (const row of rows) for (const [skill, n] of Object.entries(row.omittedIdCounts)) counts[skill]=(counts[skill]??0)+n;
    return {skillInstances:rows.reduce((s,x)=>s+x.equipped,0),missingInstances:rows.reduce((s,x)=>s+x.omitted,0),
      capturesMissingSkills:rows.filter(x=>x.omitted>0).length, distinctMissingIds:Object.keys(counts).length,
      missingIds:Object.fromEntries(Object.entries(counts).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])))};
  }
  const summary={
    sourceRevision:revision,captures:audit.length, v4SkillCompleteAndOtherMappedInputs:audit.filter(a=>a.skillComplete).length,
    capturesWithMissingV4Skills:audit.filter(a=>a.v4MissingCount>0).length,
    distinctMissingV4Ids:Object.keys(Object.assign({},...audit.map(a=>a.v4MissingIdCounts))).length,
    capturesWithNonSkillExclusions:audit.filter(a=>a.nonSkillExclusions.length).length,
    exclusionCounts:Object.fromEntries([...new Set(audit.flatMap(a=>a.nonSkillExclusions))].map(reason=>[reason,audit.filter(a=>a.nonSkillExclusions.includes(reason)).length])),
    perEngine:Object.fromEntries(engineIds.map(e=>[e,totals(e)])),
    diagnostic:diagnostic, selectedFieldSize:fieldSize||null, selectedCaptures:candidates.length,
    selectedRunnerInstances:candidates.reduce((sum,c)=>sum+c.ids.length,0),
    selectedSkillCoverage:Object.fromEntries(engineIds.map(e=>{
      const rows=candidates.map(c=>c.capture.missingByEngine[e]);const equipped=rows.reduce((s,x)=>s+x.equipped,0),omitted=rows.reduce((s,x)=>s+x.omitted,0);
      return [e,{equipped,omitted,retained:equipped-omitted}];
    })),
  };
  console.error(JSON.stringify(summary,null,2));
  const reports = {};
  if (samples > 0) {
    for (const engineId of engineIds) {
      const engine = getRaceEngine(engineId), model=modelsByEngine[engineId];
      const results=[],errors=[];
      for (const {data,capture,cards,owners,ids,track} of candidates) {
        if (!diagnostic && capture.missingByEngine[engineId].omitted) continue;
        const input=data.input, expected=data.expected;
        const runners=input.horses.map((h,i)=>{
          const card=cards[i], owner=owners[i][0], strategy=strategyMap[h.strategy];
          // All non-race-relevant aptitude slots are unknown in this source. G
          // placeholders never enter a v3/v4 evaluation for the selected race.
          const aptitudes={surface:{turf:"G",dirt:"G"},distance:{sprint:"G",mile:"G",medium:"G",long:"G"},strategy:{front:"G",pace:"G",late:"G",end:"G"}};
          aptitudes.surface[track.surface]=h.surfaceAptitude;aptitudes.distance[track.distanceCategory]=h.distanceAptitude;aptitudes.strategy[strategy]=h.strategyAptitude;
          return {id:ids[i],name:card.name,characterId:card.characterId,cardId:card.cardId,characterName:card.name,buildName:"Observed entry "+(i+1),outfitTitle:card.outfitTitle,variant:card.variant,
            stats:{speed:h.speed,stamina:h.stamina,power:h.power,guts:h.guts,wit:h.wisdom},aptitudes,strategy,mood:moodMap[h.mood],
            uniqueSkillId:"gt-"+owner.skillId,uniqueSkillLevel:owner.level,
            skillIds:[...new Set(h.skills.filter(s=>!s.isUnique).map(s=>"gt-"+s.skillId).filter(id=>model.has(id)))],
            gateBlock:gateBlock(h.gateIndex,input.horses.length),popularityRank:h.popularity};
        });
        const placements=expected.finish.map((finishTimeSeconds,i)=>({runnerId:ids[i],finishTimeSeconds}))
          .sort((a,b)=>a.finishTimeSeconds-b.finishTimeSeconds).map((row,i)=>({...row,place:i+1}));
        const equipped = new Map(runners.map(r=>[r.id,new Set([r.uniqueSkillId,...r.skillIds])]));
        const activationMap=new Map();
        for(const [i,skill] of expected.skillStarts??[]) {
          const runnerId=ids[i],skillId="gt-"+skill;
          if (equipped.get(runnerId)?.has(skillId)) activationMap.set(JSON.stringify([runnerId,skillId]),{runnerId,skillId});
        }
        const fixture={id:data.name,split:"calibration",provenance:{kind:"game-replay",sourceUrl:sourceBase+"/tests/fixtures/accuracy/"+capture.file,
          sourceDescription:"Publicly documented official race regression capture; selected by source for mechanic-specific regressions",region:"global",event:"Practice/room capture; exact event unknown",observedOn:null,publishedOn:"2026-12-19",sourceRevision:revision,clientVersion:null,
          selectionNotes:"All eligible captures selected by course/field size and input representability, before outcome comparisons."},
          setup:{trackId:track.id,groundCondition:goingMap[input.groundCondition],weather:input.weather,season:seasonMap[input.season],grade:gradeMap[input.grade],teams:[],runners},
          observations:[{sourceRecordId:capture.sourceBlobSHA1,placements,...(Array.isArray(expected.skillStarts)?{activatedSkills:[...activationMap.values()]}:{})}]};
        try {
          // Validate every mapped datum. This is still not a strict complete-observation
          // benchmark because of unobserved unused aptitudes, historical definitions,
          // omitted skills (diagnostic mode) and v4's unavailable exact start grid.
          parseObservedRaceCorpus({schemaVersion:1,kind:"observed-game-races",fixtures:[fixture]},catalog);
          const result=compareObservedFixture(fixture,catalog,samples,"globalsim-diagnostic-v1",engine);
          results.push({...result,missingSkillInputs:capture.missingByEngine[engineId]});
          console.error(`${engineId} ${capture.file}: winner time error ${result.winnerTime.absoluteMeanError?.toFixed(3)}s, place MAE ${result.meanAbsolutePlaceError.toFixed(3)}`);
        }catch(error){errors.push({file:capture.file,error:String(error)});console.error(engineId,capture.file,String(error));}
      }
      reports[engineId]={compared:results.length,failed:errors,summary:results.length?summarizeObservedComparisons(results):null,results};
    }
  }
  const report={schemaVersion:1,kind:"compatibility-limited-captured-race-diagnostic",summary,audit,
    caveats:[
      "Source publisher identifies these as official game observations, but the 84 regression fixtures were selected for particular mechanic cases, not sampled from a representative CM population.",
      "This adapter never runs GlobalSim or reconstructs original RNG. Each engine uses independent predefined seeds. A single observed race per field has high outcome variance.",
      "Raw finish crossing seconds (not UI rounded winner display or time corrected for race mode). Career singleMode and unsupported team-rank bonuses are excluded.",
      "Missing skills are explicitly counted and omitted only in diagnostic mode; they may causally change every runner's performance. A skill-complete source row still cannot guarantee all start-lane/patch inputs match.",
      "Source fixture does not supply full aptitudes, client patch/date per capture or mode-specific event metadata. Unknown unused aptitude slots use G placeholders not consulted for the selected race. Gate blocks are inferred from post grouping; v3/v4 randomize exact starting lanes.",
      "Historical embedded skill definitions may differ from current Global tables. All source capture skills remain in the external checkout; only compatibility counts and computed comparisons are returned.",
      "Activation comparisons cover known retained equipped skills only; omitted skills and unmodeled triggers can change observed activation rates.",
    ], reports};
  console.log(JSON.stringify({summary,reports:Object.fromEntries(Object.entries(reports).map(([id,r])=>[id,{compared:r.compared,failed:r.failed,summary:r.summary}]))},null,2));
  const output=flag("out","");
  if(output) await writeFile(output,JSON.stringify(report,null,2)+"\n",{flag:"wx"});
} finally { await server.close(); }
