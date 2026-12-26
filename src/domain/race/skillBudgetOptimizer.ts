import { createGlobalSkillEngineMap, globalSkillOptions, globalSkills, inheritedUniqueSkillOptions, unmodeledSourceSkillOptions } from "../../data/skills";
import { isTemporaryOpponentId } from "../uma/roster";
import { defaultRaceEngine, type BatchCatalog, type RaceEngine } from "./engineRegistry";
import type { RaceSetup } from "./engines/v4/types";
import { pairedWinInterval, winEvidence } from "./pairedUncertainty";
import type { RunnerBuild } from "../uma/types";
import { createV4GlobalSkillEngineMap } from "./engines/v4/skillMetadata";
import { resolveActiveSkillIds } from "../skills/selection";
import {
  defaultStatOptimizationConfiguration, statOptimizationMaxRaces,
  type StatOptimizationMetrics, type StatOptimizationComparison, type StatOptimizationObjective,
  type StatOptimizationProgress,
} from "./statOptimizer";

export type SkillBudgetRequest = {
  runnerId: string;
  /** Total base-cost SP for the adjustable priced portfolio, not additional SP.
   * Existing fixed/unpriced skills are excluded; subtract their estimated cost separately. */
  budget: number;
  /** The user asserts these skills and their catalog prerequisites are accessible. */
  availableSkillIds: string[];
  /** Active paid skills to retain; the owner's unique is always retained. */
  lockedSkillIds?: string[];
  objective?: StatOptimizationObjective;
  seed?: string;
  searchCandidates?: number;
  searchRaces?: number;
  holdoutRaces?: number;
};

export type PaidSkillPortfolio = {
  /** Purchased skill IDs including implied prerequisites, each counted once. */
  purchasedSkillIds: string[];
  /** Only highest active tiers; passed to engine to prevent duplicate effects. */
  activeSkillIds: string[];
  cost: number;
};

export type SkillBudgetResult = {
  runnerId: string;
  runnerName: string;
  setup: RaceSetup;
  engineId: RaceEngine["id"];
  objective: StatOptimizationObjective;
  budget: number;
  fixedSkillIds: string[];
  fixedSkills: FixedBudgetSkill[];
  unmappedSkillNames: string[];
  baseline: PaidSkillPortfolio & { metrics: StatOptimizationMetrics };
  candidate: PaidSkillPortfolio & { metrics: StatOptimizationMetrics };
  addedSkillIds: string[];
  removedSkillIds: string[];
  addedPurchasedSkillIds: string[];
  removedPurchasedSkillIds: string[];
  untestedAvailableSkillIds: string[];
  comparison: StatOptimizationComparison;
  search: {
    evaluated: number;
    trainingSeeds: string[];
    holdoutSeeds: string[];
    totalRaces: number;
    trainingTickSeconds: number;
    holdoutTickSeconds: number;
  };
};

const catalog = createGlobalSkillEngineMap();
const optionsById = new Map([...globalSkillOptions, ...inheritedUniqueSkillOptions].map(skill => [skill.id, skill]));
const inheritedIds = new Set(inheritedUniqueSkillOptions.map(skill => skill.id));
const ownerInherited = new Map<string,string>(globalSkills.flatMap(skill => skill.geneVersion
  ? [[`gt-${skill.id}`, `gt-${skill.geneVersion.id}`] as const] : []));
const sortedUnique = (ids: readonly string[]) => [...new Set(ids)].sort();
const portfolioKey = (portfolio: PaidSkillPortfolio) => portfolio.activeSkillIds.join(",");
const describeSkill = (id: string) => optionsById.get(id)?.name ?? id;
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

function priceable(id: string, ownerUniqueId: string): number {
  const skill = catalog.get(id);
  if (!skill || !optionsById.has(id) || !skill.availability.globalReleased) {
    throw new Error(`Unknown or not Global-confirmed skill: ${describeSkill(id)}. Its SP cost cannot be assumed.`);
  }
  if (id === ownerInherited.get(ownerUniqueId)) throw new Error(`Cannot add the inherited version of this Uma's own unique: ${describeSkill(id)}.`);
  if (skill.rarity === "evolved" || (skill.rarity === "unique" && !inheritedIds.has(id))) {
    throw new Error(`Cannot price owner/evolved skill: ${describeSkill(id)}. Choose a priced ordinary or explicitly accessible inherited portfolio.`);
  }
  const cost = skill.cost;
  if (cost === null || !Number.isInteger(cost) || cost < 0) {
    throw new Error(`Missing base SP cost for ${describeSkill(id)}.`);
  }
  return cost;
}

/** Canonical paid closure, independent of selected ID order. Catalog
 * prerequisites are included, deduplicated, and higher tiers supersede lower.
 * The free owner unique is not part of paid SP accounting. */
export function priceSkillPortfolio(activeOrPurchasedIds: readonly string[], ownerUniqueId: string): PaidSkillPortfolio {
  const purchased = new Set<string>();
  const visiting = new Set<string>();
  let cost = 0;
  function include(id: string) {
    if (id === ownerUniqueId || !id || purchased.has(id)) return;
    if (visiting.has(id)) throw new Error(`Cyclic skill prerequisites: ${describeSkill(id)}.`);
    const points = priceable(id, ownerUniqueId);
    visiting.add(id);
    for (const prerequisite of optionsById.get(id)?.prerequisiteIds ?? []) include(prerequisite);
    visiting.delete(id);
    purchased.add(id);
    cost += points;
  }
  sortedUnique(activeOrPurchasedIds).forEach(include);
  const superseded = new Set<string>();
  for (const id of purchased) {
    for (const lower of optionsById.get(id)?.supersedesIds ?? []) superseded.add(lower);
  }
  const purchasedSkillIds = sortedUnique([...purchased]);
  const activeSkillIds = purchasedSkillIds.filter(id => !superseded.has(id));
  return { purchasedSkillIds, activeSkillIds, cost };
}

export type FixedBudgetSkill = { id: string; name: string; modeled: boolean };
export type SkillBudgetBaseline = {
  portfolio: PaidSkillPortfolio;
  fixedSkillIds: string[];
  fixedSkills: FixedBudgetSkill[];
  unmappedSkillNames: string[];
};

const sourceOnlyById = new Map(unmodeledSourceSkillOptions.map(option=>[option.id,option]));

/** Known unpriceable skills (evolved, source-only, missing cost or unsupported)
 * remain immutable. They are NOT assumed free: the adjustable SP budget
 * excludes them and the user must account for their costs separately.
 * Unmapped names are preserved but not simulated. Arbitrary unknown IDs
 * are rejected rather than silently turning them into fixed no-ops. */
export function inspectSkillBudgetBaseline(
  runner: RunnerBuild,
  engine: RaceEngine = defaultRaceEngine,
  raceCatalog?: BatchCatalog,
): SkillBudgetBaseline {
  const selection = [...(raceCatalog?.skills??[]),...globalSkillOptions,...unmodeledSourceSkillOptions];
  const sourceMap = engine.id==="v4"?createV4GlobalSkillEngineMap():catalog;
  const fixtureById = new Map((raceCatalog?.skills??[]).map(skill=>[skill.id,skill]));
  const owner=runner.uniqueSkillId;
  const selected=[...new Set(runner.skillIds.filter(id=>id&&id!==owner))];
  const engineActive=[...new Set(resolveActiveSkillIds(selected,selection))];
  const fixed = new Set<string>();
  for(const id of selected) {
    if(!catalog.has(id)&&!sourceOnlyById.has(id)&&!fixtureById.has(id)) throw new Error(`Unknown skill ID: ${id}. Resolve it before planning.`);
    try {
      const priced=priceSkillPortfolio([id],owner);
      if(priced.activeSkillIds.some(active=>{const skill=catalog.get(active);return !skill||!engine.canModelGlobalSkill(skill);})) fixed.add(id);
    } catch { fixed.add(id); }
  }
  const adjustableActive=engineActive.filter(id=>!fixed.has(id));
  const portfolio=priceSkillPortfolio(adjustableActive,owner);
  if(sortedUnique(adjustableActive).join(",")!==portfolio.activeSkillIds.join(",")) {
    throw new Error("Current selected skill tiers disagree with their paid prerequisite closure. Resolve the skill selection before optimizing.");
  }
  // A selected lower tier suppressed by an unpriceable higher tier belongs to
  // that fixed chain, not to the priced adjustable basket.
  for(const id of selected) {
    if(!portfolio.purchasedSkillIds.includes(id)) fixed.add(id);
    else if(!engineActive.includes(id)) fixed.delete(id); // accounted for as an adjustable prerequisite, not a fixed cost
  }
  const fixedSkillIds=selected.filter(id=>fixed.has(id));
  const fixedSkills=fixedSkillIds.map(id=>{
    const source=sourceMap.get(id);
    return {
      id,name:catalog.get(id)?.name??sourceOnlyById.get(id)?.name??fixtureById.get(id)?.name??id,
      modeled:source?engine.canModelGlobalSkill(source):fixtureById.has(id),
    };
  });
  return {portfolio,fixedSkillIds,fixedSkills,unmappedSkillNames:[...new Set(runner.unmappedSkillNames??[])]};
}

export type SkillBudgetCandidate = {
  id: string;
  name: string;
  /** Base catalog cost of this tier, excluding prerequisite costs. */
  cost: number;
  /** Total cost from an empty paid portfolio. */
  closureCost: number;
  prerequisiteIds: string[];
  inherited: boolean;
};

/** Catalog eligibility is not acquisition/accessibility. The user still chooses
 * only skills they know their training/inheritance setup can purchase. */
export function getSkillBudgetCandidates(ownerUniqueId: string, engine: RaceEngine = defaultRaceEngine): SkillBudgetCandidate[] {
  return [...optionsById.values()].flatMap(option => {
    if (option.id===ownerUniqueId) return [];
    try {
      const cost=priceable(option.id, ownerUniqueId);
      const portfolio=priceSkillPortfolio([option.id],ownerUniqueId);
      const skill=catalog.get(option.id);
      if(!skill||!engine.canModelGlobalSkill(skill)) return [];
      return [{
        id:option.id,name:option.name,cost,closureCost:portfolio.cost,
        prerequisiteIds:portfolio.purchasedSkillIds.filter(id=>id!==option.id),
        inherited:inheritedIds.has(option.id),
      }];
    } catch { return []; }
  }).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}

type Outcome = { place: number; time: number; won: boolean; exhausted: boolean };
function summarize(rows: Outcome[]): StatOptimizationMetrics {
  return {
    samples: rows.length,
    winRate: mean(rows.map(row => Number(row.won))) * 100,
    averagePlace: mean(rows.map(row => row.place)),
    averageFinishTime: mean(rows.map(row => row.time)),
    exhaustionRate: mean(rows.map(row => Number(row.exhausted))) * 100,
  };
}
function improvement(a: StatOptimizationMetrics,b: StatOptimizationMetrics,objective: StatOptimizationObjective) {
  const edges = { place: b.averagePlace-a.averagePlace, win:a.winRate-b.winRate,time:b.averageFinishTime-a.averageFinishTime };
  return edges[objective];
}
function compare(a: StatOptimizationMetrics,b: StatOptimizationMetrics,objective: StatOptimizationObjective): number {
  for (const metric of [objective,"place","win","time"] as const) {
    const edge = improvement(a,b,metric);
    if (Math.abs(edge)>1e-9) return edge;
  }
  return 0;
}

/** Add one explicitly accessible skill or exchange one unlocked active tier.
 * Search is deliberately bounded, no real-game availability inference. */
function proposals(anchor: PaidSkillPortfolio, available: string[], locked: Set<string>, budget: number, owner: string, seen: Set<string>, validWithFixed:(portfolio:PaidSkillPortfolio)=>boolean): { skillId:string; portfolio:PaidSkillPortfolio }[] {
  const candidates: {skillId:string;portfolio:PaidSkillPortfolio;removed:boolean}[] = [];
  const unique = new Set<string>();
  function consider(skillId:string, remaining:string[], removed:boolean) {
    const portfolio = priceSkillPortfolio([...remaining,skillId],owner);
    const key = portfolioKey(portfolio);
    if (portfolio.cost > budget || seen.has(key) || unique.has(key)
      || !portfolio.activeSkillIds.includes(skillId)
      || [...locked].some(id=>!portfolio.activeSkillIds.includes(id)) || !validWithFixed(portfolio)) return;
    unique.add(key);
    candidates.push({skillId,portfolio,removed});
  }
  for(const skillId of available) {
    if (anchor.activeSkillIds.includes(skillId)) continue;
    consider(skillId,anchor.activeSkillIds,false);
    for (const drop of anchor.activeSkillIds) {
      if(!locked.has(drop)) consider(skillId,anchor.activeSkillIds.filter(id=>id!==drop),true);
    }
  }
  // Try an additive upgrade first, then a sensible use of the remaining
  // budget. A stage diversifies requested skills before testing more swaps.
  return candidates.sort((a,b)=>Number(a.removed)-Number(b.removed)||b.portfolio.cost-a.portfolio.cost);
}

export async function optimizeSkillBudget(
  setup: RaceSetup,
  raceCatalog: BatchCatalog,
  request: SkillBudgetRequest,
  options: { engine?: RaceEngine; signal?:AbortSignal; onProgress?:(progress:StatOptimizationProgress)=>void; yieldBetweenRaces?:()=>Promise<void> } = {},
): Promise<SkillBudgetResult> {
  const engine=options.engine??defaultRaceEngine;
  const objective=request.objective??"place";
  if (!["place","win","time"].includes(objective)) throw new Error("Unknown skill optimization objective.");
  if (!Number.isInteger(request.budget)||request.budget<0||request.budget>30000) throw new Error("Skill budget must be an integer from 0 to 30000.");
  const fixed=structuredClone(setup);
  if(fixed.runners.length<2||new Set(fixed.runners.map(r=>r.id)).size!==fixed.runners.length) throw new Error("Use a fixed field of at least two distinct entrants.");
  const runner=fixed.runners.find(r=>r.id===request.runnerId);
  if(!runner||isTemporaryOpponentId(runner.id)) throw new Error("Choose a personal Uma.");
  const owner=runner.uniqueSkillId;
  const inspected=inspectSkillBudgetBaseline(runner,engine,raceCatalog);
  const baseline=inspected.portfolio;
  if (baseline.cost>request.budget) throw new Error(`Current adjustable portfolio costs ${baseline.cost} base SP, above the requested ${request.budget}. Increase the budget or edit the build first.`);
  const fixedIds=new Set(inspected.fixedSkillIds);
  const selection=[...raceCatalog.skills,...globalSkillOptions,...unmodeledSourceSkillOptions];
  const engineActive=[...new Set(resolveActiveSkillIds(runner.skillIds.filter(id=>id!==owner),selection))];
  const fixedActive=engineActive.filter(id=>fixedIds.has(id));
  function selectedSkillOrder(portfolio:PaidSkillPortfolio) {
    const activeSet=new Set(portfolio.activeSkillIds);
    const retained=[...new Set(runner!.skillIds.filter(id=>fixedIds.has(id)||activeSet.has(id)))];
    return [...retained,...portfolio.activeSkillIds.filter(id=>!retained.includes(id))];
  }
  function validWithFixed(portfolio:PaidSkillPortfolio) {
    const resultingActive=new Set(resolveActiveSkillIds(selectedSkillOrder(portfolio),selection));
    return !portfolio.purchasedSkillIds.some(id=>fixedIds.has(id)) && [...fixedActive,...portfolio.activeSkillIds].every(id=>resultingActive.has(id));
  }
  if(!validWithFixed(baseline)) throw new Error("Cannot preserve all fixed skill effects with the current priced portfolio.");
  const available=[...new Set(request.availableSkillIds)];
  if(available.length>24) throw new Error("Choose at most 24 accessible candidates per search.");
  for(const id of available) {
    if(!id||id===owner) throw new Error("The owner unique cannot be a paid candidate.");
    const portfolio=priceSkillPortfolio([id],owner);
    for(const active of portfolio.activeSkillIds) {
      const source=catalog.get(active);
      if(!source||!engine.canModelGlobalSkill(source)) throw new Error(`Selected engine cannot model ${describeSkill(active)}.`);
    }
  }
  const locked=new Set(request.lockedSkillIds??[]);
  if([...locked].some(id=>!baseline.activeSkillIds.includes(id))) throw new Error("Lock only active paid skills in the current build.");
  if(!available.length) throw new Error("Choose at least one accessible candidate skill.");
  const config={
    searchCandidates:request.searchCandidates??defaultStatOptimizationConfiguration.searchCandidates,
    searchRaces:request.searchRaces??defaultStatOptimizationConfiguration.searchRaces,
    holdoutRaces:request.holdoutRaces??defaultStatOptimizationConfiguration.holdoutRaces,
  };
  const total=statOptimizationMaxRaces(config);
  const seed=request.seed??fixed.seed;
  const trainingSeeds=Array.from({length:config.searchRaces},(_,i)=>`skill-budget-search::${seed}::${i+1}`);
  const holdoutSeeds=Array.from({length:config.holdoutRaces},(_,i)=>`skill-budget-holdout::${seed}::${i+1}`);
  const trainingTickSeconds=Math.max(.5,fixed.tickSeconds??engine.simulationTickSeconds);
  const holdoutTickSeconds=fixed.tickSeconds??engine.simulationTickSeconds;
  const yieldToBrowser=options.yieldBetweenRaces??(()=>new Promise<void>(resolve=>setTimeout(resolve,0)));
  let completed=0,evaluated=0;
  let phase:StatOptimizationProgress["phase"]="search";
  const progress=()=>options.onProgress?.({completed,total,phase,candidatesEvaluated:evaluated});
  const checkAbort=()=>{if(options.signal?.aborted)throw new DOMException("Optimization cancelled.","AbortError");};
  async function assess(portfolio:PaidSkillPortfolio,seeds:string[],tickSeconds:number):Promise<Outcome[]>{
    const variant={...fixed,runners:fixed.runners.map(r=>r.id===runner!.id?{...r,skillIds:selectedSkillOrder(portfolio)}:r)};
    const outcomes:Outcome[]=[];
    for(const raceSeed of seeds) {
      checkAbort();
      const race=engine.simulateRace({...variant,seed:raceSeed,tickSeconds},raceCatalog);
      const p=race.placements.find(p=>p.runnerId===runner!.id);
      const stats=race.runners.find(p=>p.runnerId===runner!.id);
      if(!p||!Number.isFinite(p.finishTime)||p.finishTime<=0||!Number.isInteger(p.place)||p.place<1||p.place>fixed.runners.length) throw new Error("A simulated race did not return a valid selected-entrant result.");
      outcomes.push({place:p.place,time:p.finishTime,won:p.place===1,exhausted:Boolean(stats&&stats.remainingStamina<=1)});
      completed++;progress();
      await yieldToBrowser();checkAbort();
    }
    return outcomes;
  }
  checkAbort();progress();
  let best=baseline,bestMetrics=summarize(await assess(baseline,trainingSeeds,trainingTickSeconds));
  evaluated++;
  const seen=new Set([portfolioKey(baseline)]);
  const tested=new Set<string>();
  const testLimit=config.searchCandidates-1;
  let remaining=testLimit;
  for(let stage=0;stage<2;stage++){
    const anchor=stage===0?baseline:best;
    const pool=proposals(anchor,available,locked,request.budget,owner,seen,validWithFixed);
    const stageLimit=stage===0?Math.ceil(testLimit*.65):remaining;
    for(let i=0;i<stageLimit&&remaining>0&&pool.length;i++){
      // Diversify requested skill IDs before examining alternate swaps.
      const index=pool.findIndex(p=>!tested.has(p.skillId));
      const target=pool.splice(index<0?0:index,1)[0];
      const key=portfolioKey(target.portfolio);
      if(seen.has(key))continue;
      seen.add(key);tested.add(target.skillId);
      const measured=summarize(await assess(target.portfolio,trainingSeeds,trainingTickSeconds));
      evaluated++;remaining--;
      if(compare(measured,bestMetrics,objective)>0){best=target.portfolio;bestMetrics=measured;}
    }
  }
  // Choose before evaluating independent holdout; no re-selection.
  const finalist=best;
  phase="holdout";progress();
  const baselineRuns=await assess(baseline,holdoutSeeds,holdoutTickSeconds);
  const candidateRuns=portfolioKey(finalist)===portfolioKey(baseline)
    ?baselineRuns:await assess(finalist,holdoutSeeds,holdoutTickSeconds);
  const a=summarize(baselineRuns),b=summarize(candidateRuns);
  let winsGained=0,winsLost=0;
  for(let i=0;i<holdoutSeeds.length;i++){
    winsGained+=Number(candidateRuns[i].won&&!baselineRuns[i].won);
    winsLost+=Number(!candidateRuns[i].won&&baselineRuns[i].won);
  }
  const interval=pairedWinInterval(winsGained,winsLost,holdoutSeeds.length);
  checkAbort();
  return {
    runnerId:runner.id,runnerName:runner.buildName||runner.name, setup:fixed,engineId:engine.id,objective,budget:request.budget,
    fixedSkillIds:inspected.fixedSkillIds,fixedSkills:inspected.fixedSkills,unmappedSkillNames:inspected.unmappedSkillNames,
    baseline:{...baseline,metrics:a},candidate:{...finalist,metrics:b},
    addedSkillIds:finalist.activeSkillIds.filter(id=>!baseline.activeSkillIds.includes(id)),
    removedSkillIds:baseline.activeSkillIds.filter(id=>!finalist.activeSkillIds.includes(id)),
    addedPurchasedSkillIds:finalist.purchasedSkillIds.filter(id=>!baseline.purchasedSkillIds.includes(id)),
    removedPurchasedSkillIds:baseline.purchasedSkillIds.filter(id=>!finalist.purchasedSkillIds.includes(id)),
    untestedAvailableSkillIds:available.filter(id=>!tested.has(id)&&!baseline.activeSkillIds.includes(id)),
    comparison:{
      winDeltaPp:(winsGained-winsLost)/holdoutSeeds.length*100,winIntervalPp:interval,winEvidence:winEvidence(interval),
      placesGained:a.averagePlace-b.averagePlace,secondsSaved:a.averageFinishTime-b.averageFinishTime,winsGained,winsLost,samples:holdoutSeeds.length,
      improved:improvement(b,a,objective)>1e-9,
    },
    search:{evaluated,trainingSeeds,holdoutSeeds,totalRaces:completed,trainingTickSeconds,holdoutTickSeconds},
  };
}
