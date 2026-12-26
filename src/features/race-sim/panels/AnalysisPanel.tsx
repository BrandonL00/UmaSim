import { Clock, Download, Flag, Medal, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { characterTemplates } from "../../../data/characters";
import { globalSkills, createGlobalSkillEngineMap } from "../../../data/skills";
import {
  accuracyLedger,
  accuracyStatusLabels,
  countAccuracyStatuses,
} from "../../../validation/accuracyLedger";
import type {
  BatchRunReference,
  BatchRunnerSummary,
  BatchSimulationProgress,
  RaceBatchResult,
} from "../../../domain/race/engines/v2/simulateRaceBatch";
import type { RaceRunLog } from "../../../domain/race-config/runHistory";
import type { RaceResult, RaceSetup } from "../../../domain/race/engines/v2/types";
import { buildGlobalSkillCoverageReport, type EquippedCoverage } from "../../../validation/globalSkillCoverage";
import type { RunnerBuild, StoredUma } from "../../../domain/uma/types";
import { createV4GlobalSkillEngineMap } from "../../../domain/race/engines/v4/skillMetadata";
import { defaultRaceEngine } from "../../../domain/race/engineRegistry";
import { SkillImpactPanel } from "./SkillImpactPanel";
import { BuildPlannerPanel } from "./BuildPlannerPanel";
import { TeamAnalysisPanel } from "./TeamAnalysisPanel";

const accuracyStatusCounts = countAccuracyStatuses();
const globalSkillCoverage = buildGlobalSkillCoverageReport(globalSkills);
const sourceOnlySkillCount = defaultRaceEngine.id === "v4" ? createV4GlobalSkillEngineMap().size - createGlobalSkillEngineMap().size : 0;
const debugLogsAvailable = import.meta.env.DEV;

export type BatchView = "overview" | "runs" | "skills" | "impact" | "planner" | "teams";

export type SimulationCoverage = EquippedCoverage;

export type AnalysisPanelProps = {
  activeReplayRunIndex: number | null;
  batchResult: RaceBatchResult | null;
  batchView: BatchView;
  hasRunSimulation: boolean;
  isSimulating: boolean;
  simulationProgress: BatchSimulationProgress | null;
  inspectedBatchRunner: RaceBatchResult["runners"][number] | null;
  onBackToBatch: () => void;
  onBatchViewChange: (view: BatchView) => void;
  onClearRunHistory: () => void;
  onExportRunHistory: () => void;
  onExportBatch: () => void;
  onInspectBatchRunner: (runnerId: string) => void;
  onInspectRunner: (runnerId: string) => void;
  onLoadDebugSetup: (setup: RaceSetup) => void;
  onLoadRunLog: (log: RaceRunLog) => void;
  onOpenReplay: (runIndex: number) => void;
  result: RaceResult;
  runHistory: RaceRunLog[];
  runMode: "replay" | "analysis";
  selectedRunners: RunnerBuild[];
  savedUmas: readonly StoredUma[];
  simulationCoverage: SimulationCoverage;
};

export function AnalysisPanel({
  activeReplayRunIndex,
  batchResult,
  batchView,
  hasRunSimulation,
  isSimulating,
  simulationProgress,
  inspectedBatchRunner,
  onBackToBatch,
  onBatchViewChange,
  onClearRunHistory,
  onExportRunHistory,
  onExportBatch,
  onInspectBatchRunner,
  onInspectRunner,
  onLoadDebugSetup,
  onLoadRunLog,
  onOpenReplay,
  result,
  runHistory,
  runMode,
  selectedRunners,
  savedUmas,
  simulationCoverage,
}: AnalysisPanelProps) {
  const batchActive = runMode === "analysis" && batchResult !== null;
  const resultByRunnerId = new Map(result.runners.map((runner) => [runner.runnerId, runner]));

  return (
    <div
      aria-busy={isSimulating}
      className={`${batchActive ? "panel result-panel analysis-result-panel" : "panel result-panel"}${isSimulating ? " is-simulating" : ""}`}
    >
      <div className="panel-heading">
        <Medal size={18} />
        <h2>{batchActive ? "Batch analysis" : "Single-run analysis"}</h2>
        <span className="simulation-badge">Approximate model</span>
      </div>

      <div className="simulation-coverage">
        <strong>{simulationCoverage.modeledCount}/{simulationCoverage.equippedCount}</strong>
        <span>active skills implemented{simulationCoverage.partialCount ? ` · ${simulationCoverage.partialCount} partial` : ""}</span>
      </div>

      {simulationCoverage.ignoredSkills.length || simulationCoverage.partialSkills.length ? (
        <details className="accuracy-ledger"><summary>Equipped skill limitations</summary>
          {simulationCoverage.ignoredSkills.length ? <p>Unmodeled: {simulationCoverage.ignoredSkills.join(", ")}</p> : null}
          {simulationCoverage.partialSkills.length ? <p>Partial: {simulationCoverage.partialSkills.join(", ")}</p> : null}
        </details>
      ) : null}
      <details className="accuracy-ledger">
        <summary>
          Model accuracy: {accuracyStatusCounts.verified} verified, {accuracyStatusCounts.approximation} approximate
        </summary>
        <p>
          Review model limitations before theorycrafting.
        </p>
        <div className="catalog-coverage-summary">
          <div><span>Global + inherited</span><strong>{globalSkillCoverage.allVariants.fullyModeledSkillCount}/{globalSkillCoverage.allVariants.skillCount}</strong></div>
          <div><span>Partial</span><strong>{globalSkillCoverage.allVariants.partiallyModeledSkillCount}</strong></div>
          <div><span>Unsupported</span><strong>{globalSkillCoverage.allVariants.unsupportedSkillCount}</strong></div>
        </div>
        <p>Implementation coverage is not proof of game accuracy.{sourceOnlySkillCount ? ` Plus ${sourceOnlySkillCount} source-only spirit skills when explicitly entered.` : ""}</p>
        {globalSkillCoverage.allVariants.unsupportedSkills.length > 0 || globalSkillCoverage.allVariants.partialSkills.length > 0 ? (
          <details className="unique-coverage-list">
            <summary>Remaining skill gaps ({globalSkillCoverage.allVariants.unsupportedSkillCount + globalSkillCoverage.allVariants.partiallyModeledSkillCount})</summary>
            <div>
              {globalSkillCoverage.allVariants.unsupportedSkills.map(skill => <p key={skill.id}><strong>{skill.name} ({skill.id})</strong><span>Unmodeled · {formatCoverageBlockers(skill.report)}</span></p>)}
              {globalSkillCoverage.allVariants.partialSkills.map(skill => <p key={skill.id}><strong>{skill.name} ({skill.id})</strong><span>Partial · {formatCoverageBlockers(skill.report)}</span></p>)}
            </div>
          </details>
        ) : null}
        <div className="accuracy-ledger-list">
          {accuracyLedger.map((entry) => (
            <div className={`accuracy-ledger-row is-${entry.status}`} key={entry.id}>
              <span>{accuracyStatusLabels[entry.status]}</span>
              <div>
                <strong>{entry.label}</strong>
                <p>{entry.summary}</p>
              </div>
            </div>
          ))}
        </div>
      </details>

      {batchActive ? (
        <BatchAnalysis
          activeReplayRunIndex={activeReplayRunIndex}
          busy={isSimulating}
          inspectedRunner={inspectedBatchRunner}
          onBackToBatch={onBackToBatch}
          onExport={onExportBatch}
          onInspect={onInspectBatchRunner}
          onOpenReplay={onOpenReplay}
          result={batchResult}
          savedUmas={savedUmas}
          view={batchView}
          onViewChange={onBatchViewChange}
        />
      ) : hasRunSimulation ? (
        <div className="placements">
          {result.placements.map((placement) => {
            const summary = resultByRunnerId.get(placement.runnerId);
            const runner = selectedRunners.find((candidate) => candidate.id === placement.runnerId);
            const portrait = characterTemplates.find((character) => character.cardId === runner?.cardId)?.thumbImg;

            return (
              <button
                className={`placement-row detailed-placement-row placement-button${portrait ? " has-portrait" : ""}`}
                key={placement.runnerId}
                onClick={() => onInspectRunner(placement.runnerId)}
                type="button"
              >
                {portrait ? (
                  <img
                    alt=""
                    className="placement-portrait"
                    key={portrait}
                    loading="lazy"
                    onError={(event) => { event.currentTarget.hidden = true; }}
                    src={portrait}
                  />
                ) : null}
                <div className="placement-copy">
                  <span>#{placement.place} {runner?.characterName ?? placement.runnerName}</span>
                  <small>
                    {runner?.buildName ?? "Unnamed build"} · {placement.finishTime.toFixed(2)}s
                    {summary && summary.gapToWinner > 0 ? ` · +${summary.gapToWinner.toFixed(2)}s` : " · Winner"}
                  </small>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="analysis-empty-state">
          <Flag aria-hidden="true" size={30} strokeWidth={1.7} />
          <div>
            <strong>Ready to race</strong>
            <p>Run a batch for analysis and Build Planner, or replay a seed for a detailed trace.</p>
          </div>
        </div>
      )}

      {!batchActive && hasRunSimulation ? <p className="batch-analysis-intro">Run a batch to open Build Planner with a fixed race field.</p> : null}

      <RunHistory
        logs={runHistory}
        onClear={onClearRunHistory}
        onExport={onExportRunHistory}
        onLoad={onLoadRunLog}
      />
      {debugLogsAvailable ? <DebugLogDirectory onLoadSetup={onLoadDebugSetup} /> : null}

      {isSimulating ? (
        <div className="analysis-loading-overlay" role="status">
          <div className="analysis-loading-orbit" aria-hidden="true">
            <span />
          </div>
          <strong>{simulationProgress ? "Running analysis" : "Simulating race"}</strong>
          {simulationProgress ? <SimulationProgress progress={simulationProgress} /> : <p>Calculating results…</p>}
        </div>
      ) : null}
    </div>
  );
}

function SimulationProgress({ progress }: { progress: BatchSimulationProgress }) {
  const percent = progress.totalRuns ? (progress.completedRuns / progress.totalRuns) * 100 : 0;

  return (
    <div className="simulation-progress" aria-label={`${progress.completedRuns} of ${progress.totalRuns} races simulated`}>
      <div aria-hidden="true" className="simulation-progress-track">
        <i style={{ width: `${percent}%` }} />
      </div>
      <p>{progress.completedRuns} / {progress.totalRuns} races ({Math.round(percent)}%)</p>
    </div>
  );
}

function formatCoverageBlockers(report: { unsupportedConditionTokens: string[]; unsupportedEffectTypes: number[]; unsupportedMechanics?: string[] }) {
  return [
    report.unsupportedConditionTokens.length
      ? `conditions: ${report.unsupportedConditionTokens.join(", ")}`
      : null,
    report.unsupportedEffectTypes.length
      ? `effects: ${report.unsupportedEffectTypes.join(", ")}`
      : null,
    report.unsupportedMechanics?.length ? `mechanics: ${report.unsupportedMechanics.join(", ")}` : null,
  ].filter(Boolean).join(" · ") || "No fully supported activation branch";
}

function RunHistory({
  logs,
  onClear,
  onExport,
  onLoad,
}: {
  logs: RaceRunLog[];
  onClear: () => void;
  onExport: () => void;
  onLoad: (log: RaceRunLog) => void;
}) {
  return (
    <div className="run-history">
      <div className="run-history-heading">
        <div>
          <span>History</span>
          <strong>{logs.length ? `${logs.length} saved ${logs.length === 1 ? "run" : "runs"}` : "No saved runs"}</strong>
        </div>
        <div className="run-history-actions">
          <button className="icon-button" disabled={logs.length === 0} onClick={onExport} title="Export saved simulations" type="button">
            <Download size={15} />
          </button>
          <button className="icon-button" disabled={logs.length === 0} onClick={onClear} title="Clear run history" type="button">
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      {logs.length === 0 ? (
        <p className="run-history-empty">Replay a seed to save it. Load an entry to restore its setup.</p>
      ) : (
        <div className="run-history-list">
          {logs.slice(0, 6).map((log) => {
            const winner = log.result.placements[0];
            const eventCount = log.result.skillEvents.length;

            return (
              <div className="run-history-row" key={log.id}>
                <Clock size={15} />
                <div>
                  <strong>{winner?.runnerName ?? "No winner"}</strong>
                  <span>{formatRunDate(log.createdAt)} - {log.track.name} - seed {log.result.seed}</span>
                </div>
                <div className="run-history-row-actions">
                  <small>{winner ? `${winner.finishTime.toFixed(2)}s` : "--"} - {eventCount} skills</small>
                  <button onClick={() => onLoad(log)} type="button">Load setup</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

type DebugLogEntry = {
  id: string;
  event: "batch-start" | "replay-start";
  loggedAt: string;
  runCount: number | null;
  setup: RaceSetup;
};

function DebugLogDirectory({ onLoadSetup }: { onLoadSetup: (setup: RaceSetup) => void }) {
  const [entries, setEntries] = useState<DebugLogEntry[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");

  const loadEntries = () => {
    setStatus("loading");
    void fetch("/__umasim-debug-log/entries")
      .then(async (response) => {
        if (!response.ok) throw new Error("Debug log endpoint unavailable.");
        return response.json() as Promise<{ entries?: DebugLogEntry[] }>;
      })
      .then((payload) => {
        setEntries(payload.entries ?? []);
        setStatus("ready");
      })
      .catch(() => {
        setEntries([]);
        setStatus("unavailable");
      });
  };

  useEffect(() => {
    loadEntries();
  }, []);

  return (
    <div className="run-history debug-log-directory">
      <div className="run-history-heading">
        <div>
          <span>Debug log directory</span>
          <strong>{status === "loading" ? "Loading saved entries…" : `${entries.length} logged setups`}</strong>
        </div>
        <button className="icon-button" onClick={loadEntries} title="Refresh debug log entries" type="button">
          <RefreshCw size={15} />
        </button>
      </div>

      {status === "unavailable" ? (
        <p className="run-history-empty">Available in development when Vite can read <code>race-logs/debug/race-debug.ndjson</code>.</p>
      ) : entries.length === 0 && status === "ready" ? (
        <p className="run-history-empty">No logged setups.</p>
      ) : entries.length ? (
        <div className="run-history-list">
          {entries.map((entry) => (
            <div className="run-history-row" key={entry.id}>
              <Clock size={15} />
              <div>
                <strong>{entry.setup.trackId}</strong>
                <span>{formatRunDate(entry.loggedAt)} - {entry.event === "batch-start" ? `${entry.runCount ?? 0} run batch` : "single replay"} - seed {entry.setup.seed}</span>
              </div>
              <div className="run-history-row-actions">
                <small>{entry.setup.runners.length} runners</small>
                <button onClick={() => onLoadSetup(entry.setup)} type="button">Load setup</button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

type BatchAnalysisProps = {
  busy: boolean;
  activeReplayRunIndex: number | null;
  inspectedRunner: RaceBatchResult["runners"][number] | null;
  onBackToBatch: () => void;
  onExport: () => void;
  onInspect: (runnerId: string) => void;
  onOpenReplay: (runIndex: number) => void;
  onViewChange: (view: BatchView) => void;
  result: RaceBatchResult;
  savedUmas: readonly StoredUma[];
  view: BatchView;
};

function BatchAnalysis({
  busy,
  result,
  inspectedRunner,
  onInspect,
  view,
  onViewChange,
  activeReplayRunIndex,
  onOpenReplay,
  onBackToBatch,
  onExport,
  savedUmas,
}: BatchAnalysisProps) {
  const hasTeams = result.setup.runners.some(runner => runner.teamId?.trim());
  const tabs: BatchView[] = ["overview", "runs", "skills", "impact", "planner"];
  if (hasTeams) tabs.push("teams");
  return (
    <div className="batch-analysis">
      <p className="batch-analysis-intro">
        {result.runCount} deterministic runs from seed <code>{result.baseSeed}</code>. Detailed replays are regenerated from the selected run&apos;s exact seed.
      </p>
      <button className="batch-export-button" onClick={onExport} type="button">
        <Download size={14} /> Save batch
      </button>
      <div className="batch-tabs" role="tablist" aria-label="Batch analysis views">
        {tabs.map((tab) => (
          <button
            aria-selected={view === tab}
            aria-label={tab === "planner" ? "Build Planner" : undefined}
            data-team-tab={tab === "teams" ? "" : undefined}
            className={(view === tab ? "is-selected" : "") + (tab === "planner" ? " planner-tab" : "")}
            key={tab}
            onClick={() => onViewChange(tab)}
            role="tab"
            type="button"
          >
            {tab}
          </button>
        ))}
      </div>
      {activeReplayRunIndex !== null ? (
        <div className="batch-replay-context">
          <span>Replay: Run {activeReplayRunIndex} of {result.runCount}</span>
          <button onClick={onBackToBatch} type="button">Back to batch</button>
        </div>
      ) : null}
      {view === "overview" ? <BatchOverview result={result} inspectedRunner={inspectedRunner} onInspect={onInspect} onOpenReplay={onOpenReplay} /> : null}
      {view === "runs" ? <BatchRuns result={result} onOpenReplay={onOpenReplay} /> : null}
      {view === "skills" ? <BatchSkills result={result} inspectedRunner={inspectedRunner} onInspect={onInspect} /> : null}
      {view === "impact" ? <SkillImpactPanel batch={result} busy={busy} /> : null}
      {view === "planner" ? <BuildPlannerPanel batch={result} busy={busy} /> : null}
      {view === "teams" && hasTeams ? <TeamAnalysisPanel batch={result} busy={busy} savedUmas={savedUmas} /> : null}
    </div>
  );
}

function BatchOverview({ result, inspectedRunner, onInspect, onOpenReplay }: Pick<BatchAnalysisProps, "result" | "inspectedRunner" | "onInspect" | "onOpenReplay">) {
  const leader = result.runners[0];
  const [hoveredRunnerId, setHoveredRunnerId] = useState<string | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState<{ left: number; top: number } | null>(null);

  function showRunnerTooltip(runnerId: string, target: HTMLElement) {
    const bounds = target.getBoundingClientRect();
    const tooltipHeight = 116;
    const viewportPadding = 12;
    const left = Math.min(bounds.left, Math.max(viewportPadding, window.innerWidth - 274));
    const top = bounds.bottom + tooltipHeight + 8 > window.innerHeight
      ? Math.max(viewportPadding, bounds.top - tooltipHeight - 8)
      : bounds.bottom + 8;

    setHoveredRunnerId(runnerId);
    setTooltipPosition({ left, top });
  }

  function hideRunnerTooltip() {
    setHoveredRunnerId(null);
    setTooltipPosition(null);
  }

  return (
    <>
      <div className="batch-overview-hero">
        <div><span>Win leader</span><strong>{leader?.runnerName ?? "--"}</strong><small>{leader?.winRate.toFixed(0) ?? "0"}% win rate</small></div>
        <div><span>Selected build</span><strong>{inspectedRunner?.runnerName ?? "--"}</strong><small>Avg place {inspectedRunner?.averagePlace.toFixed(2) ?? "--"}</small></div>
        <div><span>Field stability</span><strong>{leader?.finishTimeP90.toFixed(2) ?? "--"}s</strong><small>Leader P90 finish</small></div>
      </div>
      <div className="batch-analysis-table" role="table" aria-label="Batch race analysis">
        <div className="batch-analysis-header" role="row">
          <span>Runner</span><span>Win</span><span>Top 3</span><span>Avg place</span><span>Avg time</span><span>P90 time</span>
        </div>
        {result.runners.map((runner) => (
          <button
            className={runner.runnerId === inspectedRunner?.runnerId ? "batch-analysis-row is-selected" : "batch-analysis-row"}
            key={runner.runnerId}
            onBlur={hideRunnerTooltip}
            onClick={() => onInspect(runner.runnerId)}
            onFocus={(event) => showRunnerTooltip(runner.runnerId, event.currentTarget)}
            onMouseEnter={(event) => showRunnerTooltip(runner.runnerId, event.currentTarget)}
            onMouseLeave={hideRunnerTooltip}
            type="button"
          >
            <strong>{runner.runnerName}</strong><span>{runner.winRate.toFixed(0)}%</span><span>{runner.topThreeRate.toFixed(0)}%</span><span>{runner.averagePlace.toFixed(2)}</span><span>{runner.averageFinishTime.toFixed(2)}s</span><span>{runner.finishTimeP90.toFixed(2)}s</span>
          </button>
        ))}
      </div>
      {inspectedRunner ? <BatchDistributions runner={inspectedRunner} runCount={result.runCount} onOpenReplay={onOpenReplay} /> : null}
      {hoveredRunnerId && tooltipPosition ? (
        <AnalysisRunnerTooltip position={tooltipPosition} runnerId={hoveredRunnerId} result={result} />
      ) : null}
    </>
  );
}

function BatchDistributions({
  runner,
  runCount,
  onOpenReplay,
}: {
  runner: BatchRunnerSummary;
  runCount: number;
  onOpenReplay: (runIndex: number) => void;
}) {
  const outliers: Array<{ label: string; run: BatchRunReference }> = [
    ...(runner.outliers.fastestWin ? [{ label: "Fastest win", run: runner.outliers.fastestWin }] : []),
    ...(runner.outliers.slowestWin ? [{ label: "Slowest win", run: runner.outliers.slowestWin }] : []),
    { label: "Worst finish", run: runner.outliers.worstFinish },
    { label: "Representative", run: runner.outliers.representative },
  ];

  return (
    <section className="batch-distributions" aria-label={`${runner.runnerName} distributions`}>
      <div className="batch-distribution-heading">
        <span>Distributions</span>
        <strong>{runner.runnerName}</strong>
      </div>
      <div className="batch-distribution-grid">
        <div className="batch-distribution-card">
          <span>Finish places</span>
          <div className="batch-place-distribution">
            {runner.placeDistribution.map((count, index) => (
              <div className="batch-distribution-row" key={index}>
                <small>#{index + 1}</small>
                <div><i style={{ width: `${(count / runCount) * 100}%` }} /></div>
                <strong>{count}</strong>
              </div>
            ))}
          </div>
        </div>
        <div className="batch-distribution-card">
          <span>Finish times</span>
          <div className="batch-time-distribution">
            {runner.finishTimeDistribution.map((bin, index) => (
              <div className="batch-distribution-row" key={index}>
                <small>{bin.start.toFixed(1)}–{bin.end.toFixed(1)}s</small>
                <div><i style={{ width: `${bin.rate}%` }} /></div>
                <strong>{bin.count}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="batch-outlier-shortcuts">
        <span>Replays</span>
        {outliers.map(({ label, run }) => (
          <button key={label} onClick={() => onOpenReplay(run.runIndex)} type="button">
            <strong>{label}</strong>
            <small>Run {run.runIndex} · #{run.place} · {run.finishTime.toFixed(2)}s</small>
          </button>
        ))}
      </div>
    </section>
  );
}

function AnalysisRunnerTooltip({
  runnerId,
  result,
  position,
}: {
  runnerId: string;
  result: RaceBatchResult;
  position: { left: number; top: number };
}) {
  const runner = result.setup.runners.find((candidate) => candidate.id === runnerId);
  const character = runner ? characterTemplates.find((candidate) => candidate.cardId === runner.cardId) : null;

  if (!runner || typeof document === "undefined") return null;

  return createPortal(
    <aside className="analysis-runner-tooltip" role="tooltip" style={position}>
      {character?.thumbImg ? <img alt="" src={character.thumbImg} /> : null}
      <span>
        <strong>{runner.characterName}</strong>
        <small>{runner.buildName}</small>
        <em>S {runner.stats.speed} · St {runner.stats.stamina} · P {runner.stats.power}</em>
        <em>{runner.strategy} · {runner.mood} · {runner.skillIds.length} skills</em>
      </span>
    </aside>,
    document.body,
  );
}

function BatchRuns({ result, onOpenReplay }: Pick<BatchAnalysisProps, "result" | "onOpenReplay">) {
  return (
    <div className="batch-runs" aria-label="Batch runs">
      {result.runs.map((run) => {
        const winner = run.placements[0];
        return (
          <div className="batch-run-row" key={run.index}>
            <span>Run {run.index}</span>
            <strong>{winner?.runnerName ?? "No winner"}</strong>
            <small>{winner?.finishTime.toFixed(2) ?? "--"}s · {run.skillEvents.length} skills</small>
            <button onClick={() => onOpenReplay(run.index)} type="button">Replay</button>
          </div>
        );
      })}
    </div>
  );
}

function BatchSkills({ result, inspectedRunner, onInspect }: Pick<BatchAnalysisProps, "result" | "inspectedRunner" | "onInspect">) {
  return (
    <section className="batch-skill-summary">
      <div className="batch-skill-runner-picker">
        {result.runners.map((runner) => (
          <button
            className={runner.runnerId === inspectedRunner?.runnerId ? "is-selected" : ""}
            key={runner.runnerId}
            onClick={() => onInspect(runner.runnerId)}
            type="button"
          >
            {runner.runnerName}
          </button>
        ))}
      </div>
      {inspectedRunner ? (
        <>
          <div><span>Skills</span><strong>{inspectedRunner.runnerName}</strong></div>
          <small>Avg. stamina left: {inspectedRunner.averageRemainingStamina.toFixed(0)}</small>
          {inspectedRunner.skills.length ? (
            <div className="batch-skill-list">
              {inspectedRunner.skills.map((skill) => (
                <div className={skill.modeled ? "batch-skill-row" : "batch-skill-row is-unmodeled"} key={skill.skillId}>
                  <strong>{skill.skillName}</strong>
                  <span>{skill.modeled ? `${skill.activationRate.toFixed(0)}% activated` : "Unmodeled"}</span>
                </div>
              ))}
            </div>
          ) : <p>No equipped skills.</p>}
        </>
      ) : null}
    </section>
  );
}

function formatRunDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}
