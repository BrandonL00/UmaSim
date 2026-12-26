import { Download, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { catalog } from "../../../data/catalog";
import { isGeneratedOpponent } from "../../../data/generatedOpponents";
import { globalSkillOptions, inheritedUniqueSkillOptions } from "../../../data/skills";
import { simulationProvenance } from "../../../data/simulationProvenance";
import type { RaceBatchResult } from "../../../domain/race/engines/v1/simulateRaceBatch";
import {
  getSkillBudgetCandidates,
  optimizeSkillBudget,
  inspectSkillBudgetBaseline,
  type PaidSkillPortfolio,
  type SkillBudgetCandidate,
  type SkillBudgetRequest,
  type SkillBudgetResult,
} from "../../../domain/race/skillBudgetOptimizer";
import {
  defaultStatOptimizationConfiguration,
  thoroughStatOptimizationConfiguration,
  statOptimizationMaxRaces,
  type StatOptimizationProgress,
} from "../../../domain/race/statOptimizer";

const options = [...globalSkillOptions, ...inheritedUniqueSkillOptions];
const inheritedIds = new Set(inheritedUniqueSkillOptions.map(skill => skill.id));
const names = new Map(options.map(skill => [skill.id, skill.name]));
const name = (id: string) => (names.get(id) ?? id) + (inheritedIds.has(id) ? " (Inherited)" : "");
const normalName = (value: string) => value.trim().toLocaleLowerCase();
const defaultRunner = (batch: RaceBatchResult) => batch.setup.runners.find(runner => !isGeneratedOpponent(runner));
const maxCandidates = 24;
const signed = (value: number, decimals = 0) => {
  const fixed = value.toFixed(decimals);
  return Number(fixed) === 0 ? (0).toFixed(decimals) : value > 0 ? "+" + fixed : fixed;
};

type PortfolioInspection = {
  portfolio: PaidSkillPortfolio | null;
  fixedSkills: { id: string; name: string; modeled: boolean }[];
  unmappedSkillNames: string[];
  error: string;
};
function readPortfolio(runner: ReturnType<typeof defaultRunner>): PortfolioInspection {
  const empty = { portfolio: null, fixedSkills: [], unmappedSkillNames: [] };
  if (!runner) return { ...empty, error: "" };
  try {
    const inspected = inspectSkillBudgetBaseline(runner, undefined, catalog);
    return { ...inspected, error: "" };
  } catch (error) {
    return { ...empty, error: error instanceof Error ? error.message : "The complete skill cost is not available." };
  }
}

export function SkillBudgetPlannerPanel({ batch, busy }: { batch: RaceBatchResult; busy: boolean }) {
  const [runnerId, setRunnerId] = useState(() => defaultRunner(batch)?.id ?? "");
  const [budget, setBudget] = useState(() => String(readPortfolio(defaultRunner(batch)).portfolio?.cost ?? ""));
  const [objective, setObjective] = useState<NonNullable<SkillBudgetRequest["objective"]>>("place");
  const [query, setQuery] = useState("");
  const [available, setAvailable] = useState<string[]>([]);
  const [keep, setKeep] = useState<string[]>([]);
  const [searchSize, setSearchSize] = useState<"quick" | "thorough">("quick");
  const [progress, setProgress] = useState<StatOptimizationProgress | null>(null);
  const [report, setReport] = useState<SkillBudgetResult | null>(null);
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null);
  const personal = batch.setup.runners.filter(runner => !isGeneratedOpponent(runner));
  const runner = personal.find(candidate => candidate.id === runnerId);
  const { portfolio, fixedSkills, unmappedSkillNames, error } = useMemo(() => readPortfolio(runner), [runner]);
  const excludedCost = fixedSkills.length > 0 || unmappedSkillNames.length > 0;
  const candidates = useMemo(() => runner && portfolio ? getSkillBudgetCandidates(runner.uniqueSkillId).filter(candidate => !portfolio.activeSkillIds.includes(candidate.id) && !fixedSkills.some(fixed => fixed.id === candidate.id || candidate.prerequisiteIds.includes(fixed.id))) : [], [runner, portfolio, fixedSkills]);
  const byId = useMemo(() => new Map(candidates.map(candidate => [candidate.id, candidate])), [candidates]);
  const track = catalog.tracks.find(candidate => candidate.id === batch.setup.trackId);
  const running = progress !== null || controller.current !== null;
  const locked = busy || running;
  const searchConfig = searchSize === "quick" ? defaultStatOptimizationConfiguration : thoroughStatOptimizationConfiguration;
  const filtered = normalName(query).length >= 2
    ? candidates.filter(candidate => !available.includes(candidate.id) && normalName(name(candidate.id)).includes(normalName(query))) : [];
  const validBudget = portfolio !== null && budget !== "" && Number.isInteger(Number(budget)) && Number(budget) >= portfolio.cost && Number(budget) <= 30000;

  useEffect(() => {
    const selected = defaultRunner(batch);
    setRunnerId(selected?.id ?? "");
    setBudget(String(readPortfolio(selected).portfolio?.cost ?? ""));
    setAvailable([]);
    setKeep([]);
    setQuery("");
    setReport(null);
    setMessage("");
    setProgress(null);
    return () => { controller.current?.abort(); controller.current = null; };
  }, [batch]);
  useEffect(() => {
    if (busy) controller.current?.abort();
  }, [busy]);

  function reset() {
    setMessage("");
    setReport(null);
  }

  function selectRunner(id: string) {
    const selection = personal.find(candidate => candidate.id === id);
    setRunnerId(id);
    setBudget(String(readPortfolio(selection).portfolio?.cost ?? ""));
    setAvailable([]);
    setKeep([]);
    setQuery("");
    reset();
  }

  function addCandidate(candidate: SkillBudgetCandidate) {
    if (locked || available.length >= maxCandidates || available.includes(candidate.id)) return;
    setAvailable(previous => [...previous, candidate.id]);
    setQuery("");
    reset();
  }

  async function run() {
    if (controller.current || locked || !runner || !portfolio || !validBudget || !available.length || batch.setup.runners.length < 2) return;
    const abort = new AbortController();
    controller.current = abort;
    setReport(null);
    setMessage("Preparing search…");
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (abort.signal.aborted) return;
      const result = await optimizeSkillBudget(batch.setup, catalog, {
        runnerId: runner.id,
        budget: Number(budget),
        availableSkillIds: [...available],
        lockedSkillIds: [...keep],
        objective,
        ...searchConfig,
      }, {
        signal: abort.signal,
        onProgress: value => { if (controller.current === abort) { setMessage(""); setProgress(value); } },
      });
      if (controller.current === abort && !abort.signal.aborted) setReport(result);
    } catch (error) {
      if (controller.current === abort) setMessage(abort.signal.aborted ? "Cancelled. Nothing saved." : error instanceof Error ? error.message : "Search failed. Check the selected skills and budget.");
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setProgress(null);
        if (abort.signal.aborted) setMessage("Cancelled. Nothing saved.");
      }
    }
  }

  function exportReport() {
    if (!report) return;
    const blob = new Blob([JSON.stringify({ version: 1, kind: "skill-budget-optimization", provenance: simulationProvenance, ...report }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "umasim-skill-plan.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <>
    <div className="build-planner-field">
      <strong>{track?.name ?? batch.setup.trackId}</strong>
      <small>{batch.setup.runners.length} fixed runners · last batch</small>
      <p>Same stats, opponents and race conditions. Only selected paid skills may change.</p>
    </div>
    {!runner || batch.setup.runners.length < 2 ? <p className="build-planner-note" role="status">{!runner ? "Add one of your Umas to the field, then run a batch." : "Add at least one opponent, then run a batch."}</p> : <>
      <div className="build-planner-controls">
        <label>Uma
          <select value={runnerId} disabled={locked} onChange={event => selectRunner(event.target.value)}>
            {personal.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}{candidate.buildName ? " · " + candidate.buildName : ""}</option>)}
          </select>
        </label>
      </div>
      {error || !portfolio ? <p className="build-planner-note" role="status">{error || "Unable to price the adjustable skill portfolio."} Edit the build and run a new batch; missing costs are not guessed.</p> : <>
        {excludedCost ? <div className="build-planner-note" role="status">
          <strong>Fixed outside the SP budget</strong>
          <p>These skills stay unchanged. Subtract their cost from your total before entering an adjustable budget; their cost is not assumed free.</p>
          <ul>{fixedSkills.map(skill => <li key={skill.id}>{skill.name}{skill.modeled ? "" : " (not simulated)"}</li>)}{unmappedSkillNames.map((skill,index) => <li key={index}>{skill} (unmapped; not simulated)</li>)}</ul>
        </div> : null}
        <div className="build-planner-controls">
          <label>{excludedCost ? "Adjustable base SP" : "Total base SP"}
            <input type="number" inputMode="numeric" min={portfolio.cost} max={30000} step={1} value={budget} disabled={locked} onChange={event => { setBudget(event.target.value); reset(); }} />
          </label>
          <small>Current {excludedCost ? "adjustable" : "paid"} skills: {portfolio.cost.toLocaleString()} SP. {validBudget ? `${(Number(budget) - portfolio.cost).toLocaleString()} SP extra.` : "Budget must cover current paid skills."} Hint discounts are not included.</small>
          <label>Optimize for
            <select value={objective} disabled={locked} onChange={event => { setObjective(event.target.value as typeof objective); reset(); }}>
              <option value="place">Average place</option><option value="win">Win rate</option><option value="time">Finish time</option>
            </select>
          </label>
        </div>
        <div className="build-planner-candidates">
          <h4>Available skills <small>{available.length}/{maxCandidates}</small></h4>
          <p>Choose skills and their prerequisites you can actually obtain, including inherits. No deck availability is assumed.</p>
          <div className="build-planner-controls">
            <label>Search skills
              <div className="build-planner-search">
                <Search size={16} aria-hidden="true"/>
                <input type="search" placeholder="Type a skill name" value={query} disabled={locked || available.length >= maxCandidates} onChange={event => setQuery(event.target.value)} />
              </div>
            </label>
          </div>
          {normalName(query).length >= 2 ? <div className="build-planner-search-results" aria-label="Skill search results">
            {filtered.slice(0, 12).map(candidate => <button key={candidate.id} type="button" disabled={locked || available.length >= maxCandidates} onClick={() => addCandidate(candidate)}>
              <span><strong>{candidate.name}{candidate.inherited ? " (Inherited)" : ""}</strong>{candidate.prerequisiteIds.length ? <small>Requires {candidate.prerequisiteIds.map(name).join(", ")}</small> : null}</span><b>{candidate.closureCost} SP</b>
            </button>)}
            {filtered.length > 12 ? <small>{filtered.length - 12} more; narrow your search.</small> : null}
            {!filtered.length ? <p>No matching priced, modeled candidates.</p> : null}
          </div> : <small>Type at least 2 letters to find candidates.</small>}
          {available.length ? <div className="build-planner-selected" aria-label="Selected available skills">
            {available.map(id => <div key={id}><span>{name(id)} <small>{byId.get(id)?.closureCost ?? 0} SP</small></span><button type="button" aria-label={"Remove " + name(id)} className="ghost-button" disabled={locked} onClick={() => { setAvailable(previous => previous.filter(candidate => candidate !== id)); reset(); }}><X size={16} aria-hidden="true"/></button></div>)}
          </div> : null}
          <small>Listed cost includes prerequisites before discounts; shared purchases count only once in a plan.</small>
        </div>
        <details className="build-planner-advanced">
          <summary>Keep skills and search size</summary>
          {portfolio.activeSkillIds.length ? <>
            <p>Unlocked paid skills may be replaced. The owner's unique always stays.</p>
            <div className="build-planner-keep">
              {portfolio.activeSkillIds.map(id => <label key={id}><input type="checkbox" checked={keep.includes(id)} disabled={locked} onChange={event => { setKeep(previous => event.target.checked ? [...previous, id] : previous.filter(skill => skill !== id)); reset(); }} /><span>{name(id)}</span></label>)}
            </div>
            <button type="button" className="ghost-button" disabled={locked} onClick={() => { setKeep(keep.length === portfolio.activeSkillIds.length ? [] : [...portfolio.activeSkillIds]); reset(); }}>{keep.length === portfolio.activeSkillIds.length ? "Unlock all" : "Keep all current skills"}</button>
          </> : <p>No paid skills to lock. The owner's unique always stays.</p>}
          <div className="build-planner-controls">
            <label>Search size
              <select value={searchSize} disabled={locked} onChange={event => { setSearchSize(event.target.value as typeof searchSize); reset(); }}>
                <option value="quick">Quick</option><option value="thorough">Thorough</option>
              </select>
            </label>
          </div>
        </details>
        {!validBudget ? <p className="build-planner-note" role="status">Enter a whole SP budget from {portfolio.cost.toLocaleString()} to 30,000.</p> : null}
        <div className="build-planner-actions">
          <button className="primary-button" type="button" disabled={locked || !validBudget || !available.length} onClick={() => void run()}>Optimize skills</button>
          {running ? <button className="ghost-button" type="button" onClick={() => controller.current?.abort()}>Cancel</button> : null}
          {!running && report ? <button className="ghost-button" type="button" onClick={exportReport}><Download size={15} aria-hidden="true" /> Export</button> : null}
        </div>
        <small>Up to {statOptimizationMaxRaces(searchConfig)} races · {searchConfig.holdoutRaces} independent pairs. Some selected options may be untested.</small>
        {progress ? <div className="build-planner-progress" role="status">
          <progress max={progress.total} value={progress.completed} aria-label="Skill budget optimization progress" />
          <span>{progress.phase === "holdout" ? "Checking finalist" : "Testing skill combinations"} · {progress.completed}/{progress.total} races</span>
        </div> : null}
        {message ? <p className="build-planner-note" role="status">{message}</p> : null}
        {report ? <SkillBudgetPlanResult report={report} /> : null}
      </>}
    </>}
    <details className="build-planner-advanced">
      <summary>How skill planning works</summary>
      <p>Searches additions and swaps from your explicit list under the adjustable base SP budget. Prerequisites count once, superseded lower tiers do not activate, and the owner's unique stays unchanged. Skills without known cost remain fixed outside the budget. Checks one finalist on independent paired race seeds.</p>
      <p>Cannot guarantee career acquisition, discount levels or real-game accuracy. It is a bounded search, not proof of the best possible build. Nothing in your Uma Library changes.</p>
    </details>
    <small>Simulated estimates only · no saved Uma changes</small>
  </>;
}

function SkillBudgetPlanResult({ report }: { report: SkillBudgetResult }) {
  const { baseline, candidate, comparison } = report;
  const changed = report.addedSkillIds.length || report.removedSkillIds.length;
  const heading = !changed ? "No better skill portfolio found" : comparison.improved ? "Best tested skill portfolio" : "No held-out improvement";

  return <section className="build-planner-result" aria-label="Skill optimization result">
    <div className="build-planner-result-head">
      <strong>{heading}</strong>
      <small>{report.search.evaluated} portfolios tested · {comparison.samples} independent pairs</small>
      <p>{comparison.improved ? report.objective === "win" && comparison.winEvidence !== "benefit" ? "Higher estimated win rate; evidence uncertain." : "Improved point estimate on held-out races." : "Keep your reference skills for now."}</p>
    </div>
    <div className="build-planner-field">
      <strong>{baseline.cost.toLocaleString()} → {candidate.cost.toLocaleString()} {report.fixedSkills.length || report.unmappedSkillNames.length ? "adjustable " : ""}base SP</strong>
      <small>{(report.budget - candidate.cost).toLocaleString()} SP left of {report.budget.toLocaleString()}</small>
    </div>
    <div className="build-planner-skill-changes">
      <div><h4>Active skills added</h4>{report.addedSkillIds.length ? <ul>{report.addedSkillIds.map(id => <li key={id}>{name(id)}</li>)}</ul> : <small>None</small>}</div>
      <div><h4>Active skills removed</h4>{report.removedSkillIds.length ? <ul>{report.removedSkillIds.map(id => <li key={id}>{name(id)}</li>)}</ul> : <small>None</small>}</div>
    </div>
    <details className="build-planner-advanced">
      <summary>Paid skill changes (including prerequisites)</summary>
      <div className="build-planner-skill-changes">
        <div><h4>Purchase</h4>{report.addedPurchasedSkillIds.length ? <ul>{report.addedPurchasedSkillIds.map(id => <li key={id}>{name(id)}</li>)}</ul> : <small>None</small>}</div>
        <div><h4>Drop purchase</h4>{report.removedPurchasedSkillIds.length ? <ul>{report.removedPurchasedSkillIds.map(id => <li key={id}>{name(id)}</li>)}</ul> : <small>None</small>}</div>
      </div>
    </details>
    <div className="build-planner-metrics">
      <div><span>Avg. place</span><strong>{baseline.metrics.averagePlace.toFixed(2)} → {candidate.metrics.averagePlace.toFixed(2)}</strong><small>{signed(comparison.placesGained, 2)} places gained</small></div>
      <div><span>Win rate</span><strong>{baseline.metrics.winRate.toFixed(0)}% → {candidate.metrics.winRate.toFixed(0)}%</strong><small>{signed(comparison.winDeltaPp, 1)} pp</small></div>
      <div><span>Avg. time</span><strong>{baseline.metrics.averageFinishTime.toFixed(2)}s → {candidate.metrics.averageFinishTime.toFixed(2)}s</strong><small>{signed(comparison.secondsSaved, 2)}s saved</small></div>
      <div><span>Exhausted</span><strong>{baseline.metrics.exhaustionRate.toFixed(0)}% → {candidate.metrics.exhaustionRate.toFixed(0)}%</strong><small>Simulated races</small></div>
    </div>
    <p className="build-planner-note">Win-rate difference 95% range: {signed(comparison.winIntervalPp[0], 1)} to {signed(comparison.winIntervalPp[1], 1)} pp. A range crossing zero is inconclusive; this is not game accuracy.</p>
    {report.untestedAvailableSkillIds.length ? <details className="build-planner-advanced"><summary>{report.untestedAvailableSkillIds.length} selected options untested</summary><ul>{report.untestedAvailableSkillIds.map(id => <li key={id}>{name(id)}</li>)}</ul></details> : null}
  </section>;
}
