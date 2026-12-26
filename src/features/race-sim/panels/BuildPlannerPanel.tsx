import { ChartNoAxesCombined, Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { catalog } from "../../../data/catalog";
import { isGeneratedOpponent } from "../../../data/generatedOpponents";
import { simulationProvenance } from "../../../data/simulationProvenance";
import type { RaceBatchResult } from "../../../domain/race/engines/v1/simulateRaceBatch";
import {
  optimizeStats,
  defaultStatOptimizationConstraints,
  defaultStatOptimizationConfiguration,
  thoroughStatOptimizationConfiguration,
  statOptimizationMaxRaces,
  projectStatBudget,
  type StatOptimizationRequest,
} from "../../../domain/race/statOptimizer";
import type { StatBlock, StatKey } from "../../../domain/uma/types";
import { SkillBudgetPlannerPanel } from "./SkillBudgetPlannerPanel";
import "./buildPlanner.css";

const statKeys: StatKey[] = ["speed", "stamina", "power", "guts", "wit"];
const statLabels: Record<StatKey, string> = { speed: "Speed", stamina: "Stamina", power: "Power", guts: "Guts", wit: "Wit" };
const sum = (stats: StatBlock) => statKeys.reduce((total, key) => total + stats[key], 0);
const signed = (value: number, decimals = 0) => {
  const fixed = value.toFixed(decimals);
  return Number(fixed) === 0 ? (0).toFixed(decimals) : value > 0 ? "+" + fixed : fixed;
};
type StatReport = Awaited<ReturnType<typeof optimizeStats>>;
type OptimizeOptions = NonNullable<Parameters<typeof optimizeStats>[3]>;
type OptimizeProgress = Parameters<NonNullable<OptimizeOptions["onProgress"]>>[0];
const defaultRunnerId = (batch: RaceBatchResult) => batch.setup.runners.find(runner => !isGeneratedOpponent(runner))?.id ?? "";
const runnerBudget = (batch: RaceBatchResult, id: string) => {
  const runner = batch.setup.runners.find(candidate => candidate.id === id);
  return runner ? String(sum(runner.stats)) : "";
};

export function BuildPlannerPanel({ batch, busy }: { batch: RaceBatchResult; busy: boolean }) {
  const [mode, setMode] = useState<"stats" | "skills">("stats");
  useEffect(() => setMode("stats"), [batch]);
  return (
    <section className="build-planner" aria-label="Build planner">
      <header className="build-planner-heading">
        <ChartNoAxesCombined size={19} aria-hidden="true"/>
        <div><h3>Build Planner</h3><p>Plan your next training build.</p></div>
      </header>
      <div className="build-planner-modes" role="group" aria-label="Planning mode">
        <button type="button" aria-pressed={mode === "stats"} onClick={() => setMode("stats")}>Stats</button>
        <button type="button" aria-pressed={mode === "skills"} onClick={() => setMode("skills")}>Skills</button>
      </div>
      {mode === "stats" ? <StatsPlannerPanel batch={batch} busy={busy} /> : <SkillBudgetPlannerPanel batch={batch} busy={busy} />}
    </section>
  );
}

function StatsPlannerPanel({ batch, busy }: { batch: RaceBatchResult; busy: boolean }) {
  const [runnerId, setRunnerId] = useState(() => defaultRunnerId(batch));
  const [budget, setBudget] = useState(() => runnerBudget(batch, defaultRunnerId(batch)));
  const [objective, setObjective] = useState<NonNullable<StatOptimizationRequest["objective"]>>("place");
  const [locks, setLocks] = useState<Partial<Record<StatKey, boolean>>>({});
  const [caps, setCaps] = useState<Partial<Record<StatKey, string>>>({});
  const [minStamina, setMinStamina] = useState("");
  const [searchSize, setSearchSize] = useState<"quick" | "thorough">("quick");
  const [progress, setProgress] = useState<OptimizeProgress | null>(null);
  const [report, setReport] = useState<StatReport | null>(null);
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null);

  const personal = batch.setup.runners.filter(runner => !isGeneratedOpponent(runner));
  const runner = personal.find(candidate => candidate.id === runnerId);
  const opponents = batch.setup.runners.length - 1;
  const searchConfig = searchSize === "quick" ? defaultStatOptimizationConfiguration : thoroughStatOptimizationConfiguration;
  const track = catalog.tracks.find(candidate => candidate.id === batch.setup.trackId);
  const running = progress !== null || controller.current !== null;
  const locked = busy || running;

  useEffect(() => {
    const id = defaultRunnerId(batch);
    setRunnerId(id);
    setBudget(runnerBudget(batch, id));
    setLocks({});
    setCaps({});
    setMinStamina("");
    setReport(null);
    setProgress(null);
    setMessage("");
    setSearchSize("quick");
    return () => { controller.current?.abort(); controller.current = null; };
  }, [batch]);
  useEffect(() => {
    if (busy) controller.current?.abort();
  }, [busy]);

  const reset = () => { setReport(null); setMessage(""); };

  const bounds: NonNullable<StatOptimizationRequest["bounds"]> = {};
  for (const key of statKeys) {
    if (locks[key]) bounds[key] = { locked: true };
    else if (caps[key]) bounds[key] = { max: Number(caps[key]) };
  }
  if (minStamina !== "" && !locks.stamina) bounds.stamina = { ...bounds.stamina, min: Number(minStamina) };
  let defaultBounds: ReturnType<typeof defaultStatOptimizationConstraints> | undefined;
  let budgetMin = 1;
  let budgetMax: number | undefined;
  let budgetError = "";
  let projected = false;
  if (runner) {
    try {
      defaultBounds = defaultStatOptimizationConstraints(runner.stats);
      const resolved = defaultStatOptimizationConstraints(runner.stats, bounds);
      budgetMin = statKeys.reduce((total, key) => total + resolved[key].min, 0);
      budgetMax = statKeys.reduce((total, key) => total + resolved[key].max, 0);
      const reference = projectStatBudget(runner.stats, Number(budget), resolved);
      projected = statKeys.some(key => reference[key] !== runner.stats[key]);
    } catch (error) {
      budgetError = error instanceof Error ? error.message : "Check your budget and constraints.";
    }
  }
  const validBudget = budget !== "" && !budgetError;

  function selectRunner(id: string) {
    const selection = personal.find(candidate => candidate.id === id);
    setRunnerId(id);
    setBudget(selection ? String(sum(selection.stats)) : "");
    setLocks({});
    setCaps({});
    setMinStamina("");
    reset();
  }

  async function run() {
    if (controller.current || locked || !runner || opponents < 1 || !validBudget) return;
    const abort = new AbortController();
    controller.current = abort;
    setReport(null);
    setMessage("Preparing search…");
    try {
      // Yield a frame first so the cancel button is visible before the engine starts.
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (abort.signal.aborted) return;
      const next = await optimizeStats(batch.setup, catalog, {
        runnerId: runner.id,
        budget: Number(budget),
        objective,
        bounds,
        ...searchConfig,
      }, {
        signal: abort.signal,
        onProgress: value => { if (controller.current === abort) { setMessage(""); setProgress(value); } },
      });
      if (controller.current === abort && !abort.signal.aborted) setReport(next);
    } catch (error) {
      if (controller.current === abort) setMessage(abort.signal.aborted ? "Cancelled. Nothing saved." : error instanceof Error ? error.message : "Search failed. Check the budget and locks.");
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
    const blob = new Blob([JSON.stringify({ version: 1, kind: "stat-optimization", provenance: simulationProvenance, ...report }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "umasim-build-plan.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <div className="build-planner-field">
        <strong>{track?.name ?? batch.setup.trackId}</strong>
        <small>{batch.setup.runners.length} fixed runners · last batch</small>
        <p>Same opponents, skills and race conditions for every build.</p>
      </div>
      {!runner || opponents < 1 ? <p className="build-planner-note" role="status">{!runner ? "Add one of your Umas to the field, then run a batch." : "Add at least one opponent, then run a batch."}</p> : <>
        <div className="build-planner-controls">
          <label>Uma
            <select value={runnerId} disabled={locked} onChange={event => selectRunner(event.target.value)}>
              {personal.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}{candidate.buildName ? " · " + candidate.buildName : ""}</option>)}
            </select>
          </label>
          <div className="build-planner-budget">
            <label>Total stats
              <input type="number" inputMode="numeric" min={budgetMin} max={budgetMax} step={1} value={budget} disabled={locked} onChange={event => { setBudget(event.target.value); reset(); }} />
            </label>
            <button className="ghost-button" type="button" disabled={locked || Number(budget) === sum(runner.stats)} onClick={() => { setBudget(String(sum(runner.stats))); reset(); }}>Use current</button>
          </div>
          <small>Current total: {sum(runner.stats).toLocaleString()}. {projected ? "The reference is adjusted to fit your budget and constraints." : "Keep the total fixed to compare allocations."}</small>
          <label>Optimize for
            <select value={objective} disabled={locked} onChange={event => { setObjective(event.target.value as typeof objective); reset(); }}>
              <option value="place">Average place</option><option value="win">Win rate</option><option value="time">Finish time</option>
            </select>
          </label>
        </div>
        <details className="build-planner-advanced">
          <summary>Search settings</summary>
          <p>Lock a stat at its current value or lower its training cap.</p>
          <div className="build-planner-locks">
            <small>Lock current</small><small>Maximum</small>
            {statKeys.map(key => (
              <div className="build-planner-lock-row" key={key}>
                <label><input type="checkbox" checked={!!locks[key]} disabled={locked} onChange={event => { setLocks(previous => ({ ...previous, [key]: event.target.checked })); reset(); }} /> <span>{statLabels[key]} <b>{runner.stats[key]}</b></span></label>
                <input type="number" inputMode="numeric" aria-label={statLabels[key] + " maximum"} placeholder={String(defaultBounds?.[key].max ?? "")} min={1} max={defaultBounds?.[key].max} step={1} value={caps[key] ?? ""} disabled={locked || !!locks[key]} onChange={event => { setCaps(previous => ({ ...previous, [key]: event.target.value })); reset(); }} />
              </div>
            ))}
          </div>
          <div className="build-planner-controls">
            <label>Minimum stamina (optional)
              <input type="number" inputMode="numeric" placeholder="No extra minimum" min={1} max={defaultBounds?.stamina.max} step={1} value={minStamina} disabled={locked || !!locks.stamina} onChange={event => { setMinStamina(event.target.value); reset(); }} />
            </label>
            <label>Search size
              <select value={searchSize} disabled={locked} onChange={event => { setSearchSize(event.target.value as typeof searchSize); reset(); }}>
                <option value="quick">Quick</option><option value="thorough">Thorough</option>
              </select>
            </label>
            <small>Thorough checks more allocations and seeds; it takes longer.</small>
          </div>
        </details>
        {budgetError ? <p className="build-planner-note" role="status">{budgetError}</p> : null}
        <div className="build-planner-actions">
          <button className="primary-button" type="button" disabled={locked || !validBudget} onClick={() => void run()}>Optimize stats</button>
          {running ? <button className="ghost-button" type="button" onClick={() => controller.current?.abort()}>Cancel</button> : null}
          {!running && report ? <button className="ghost-button" type="button" onClick={exportReport}><Download size={15} aria-hidden="true" /> Export</button> : null}
        </div>
        <small>Up to {statOptimizationMaxRaces(searchConfig)} races · {searchConfig.holdoutRaces} independent pairs</small>
        {progress ? <div className="build-planner-progress" role="status">
          <progress max={progress.total} value={progress.completed} aria-label="Build optimization progress" />
          <span>{progress.phase === "holdout" ? "Checking finalist" : "Testing allocations"} · {progress.completed}/{progress.total} races</span>
        </div> : null}
        {message ? <p className="build-planner-note" role="status">{message}</p> : null}
        {report ? <PlannerResult report={report} original={runner.stats} /> : null}
      </>}
      <details className="build-planner-advanced">
        <summary>How planning works</summary>
        <p>Searches stat allocations within training caps and your chosen budget, then checks one finalist against the reference on independent paired race seeds. The stat budget is a planning simplification; actual careers may not achieve it. It does not search skills, inheritances or training paths.</p>
        <p>Results only estimate this simulator's performance against the last batch's fixed field. Real-game accuracy and build attainability are not guaranteed. Nothing in your Uma Library changes.</p>
      </details>
      <small>Simulated estimates only · no saved Uma changes</small>
    </>
  );
}

function PlannerResult({ report, original }: { report: StatReport; original: StatBlock }) {
  const projected = report.baseline.projected;
  const baseline = report.baseline.metrics;
  const candidate = report.candidate.metrics;
  const comparison = report.comparison;
  const changed = statKeys.some(key => report.candidate.stats[key] !== report.baseline.stats[key]);
  const heading = !changed ? "No better allocation found" : !comparison.improved
    ? "No held-out improvement"
    : "Best tested allocation";
  const evidence = comparison.improved
    ? report.objective === "win" && comparison.winEvidence !== "benefit" ? "Higher estimated win rate; evidence uncertain." : "Improved point estimate on held-out races."
    : "Keep your reference allocation for now. A limited search may miss better builds.";

  return (
    <section className="build-planner-result" aria-label="Stat optimization result">
      <div className="build-planner-result-head">
        <strong>{heading}</strong>
        <small>{report.search.evaluated} allocations tested · {comparison.samples} independent pairs</small>
        <p>{evidence}</p>
      </div>
      {projected ? <p className="build-planner-note">Reference adjusted to {report.budget.toLocaleString()} total stats; held-out metrics compare against that reference, not your original build.</p> : null}
      <table className="build-planner-stat-table" aria-label="Stat targets">
        <thead><tr><th scope="col">Stat</th><th scope="col">{projected ? "Original" : "Current"}</th>{projected ? <th scope="col">Ref.</th> : null}<th scope="col">Trial</th><th scope="col">Δ vs ref.</th></tr></thead>
        <tbody>{statKeys.map(key => {
          const delta = report.candidate.stats[key] - report.baseline.stats[key];
          return <tr key={key}><th scope="row">{statLabels[key]}</th><td>{original[key]}</td>{projected ? <td>{report.baseline.stats[key]}</td> : null}<td><strong>{report.candidate.stats[key]}</strong></td><td className={delta > 0 ? "planner-positive" : delta < 0 ? "planner-negative" : ""}>{signed(delta)}</td></tr>;
        })}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>{sum(original)}</td>{projected ? <td>{sum(report.baseline.stats)}</td> : null}<td>{sum(report.candidate.stats)}</td><td>{signed(sum(report.candidate.stats) - sum(report.baseline.stats))}</td></tr></tfoot>
      </table>
      <div className="build-planner-metrics">
        <div><span>Avg. place</span><strong>{baseline.averagePlace.toFixed(2)} → {candidate.averagePlace.toFixed(2)}</strong><small>{signed(comparison.placesGained, 2)} places gained</small></div>
        <div><span>Win rate</span><strong>{baseline.winRate.toFixed(0)}% → {candidate.winRate.toFixed(0)}%</strong><small>{signed(comparison.winDeltaPp, 1)} pp</small></div>
        <div><span>Avg. time</span><strong>{baseline.averageFinishTime.toFixed(2)}s → {candidate.averageFinishTime.toFixed(2)}s</strong><small>{signed(comparison.secondsSaved, 2)}s saved</small></div>
        <div><span>Exhausted</span><strong>{baseline.exhaustionRate.toFixed(0)}% → {candidate.exhaustionRate.toFixed(0)}%</strong><small>Simulated races</small></div>
      </div>
      <p className="build-planner-note">Win-rate difference 95% range: {signed(comparison.winIntervalPp[0], 1)} to {signed(comparison.winIntervalPp[1], 1)} pp. This reflects sampling uncertainty, not game accuracy. A range crossing zero means the win-rate difference is inconclusive.</p>
    </section>
  );
}
