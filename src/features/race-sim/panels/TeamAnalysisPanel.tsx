import { useEffect, useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import { catalog } from "../../../data/catalog";
import { isTemporaryOpponentId } from "../../../domain/uma/roster";
import { simulationProvenance } from "../../../data/simulationProvenance";
import type { RaceBatchResult } from "../../../domain/race/engines/v1/simulateRaceBatch";
import { compareTeamMember, getTeamCandidateBlocker, isCmTeamField, summarizeRaceTeams, type TeamComparisonProgress, type TeamComparisonResult, type TeamSummary } from "../../../domain/race/teamAnalysis";
import type { StoredUma } from "../../../domain/uma/types";
import "./teamAnalysis.css";

const fmt = (n: number) => n.toFixed(1);
const signed = (n: number, digits = 1) => Number(n.toFixed(digits)) === 0 ? (0).toFixed(digits) : (n > 0 ? "+" : "") + n.toFixed(digits);

function getDefaultTeam(teams: TeamSummary[]) {
  return teams.find(team => team.teamId && team.members.some(member => !isTemporaryOpponentId(member.runnerId)))?.key
    ?? teams.find(team => team.teamId)?.key ?? "";
}

export function TeamAnalysisPanel({ batch, busy, savedUmas }: { batch: RaceBatchResult; busy: boolean; savedUmas: readonly StoredUma[] }) {
  const teams = useMemo(() => summarizeRaceTeams(batch), [batch]);
  const namedTeams = teams.filter(team => team.teamId);
  const singletons = teams.filter(team => !team.teamId);
  const [teamKey, setTeamKey] = useState(() => getDefaultTeam(teams));
  const selectedTeam = namedTeams.find(team => team.key === teamKey);
  const [slotId, setSlotId] = useState(() => selectedTeam?.members[0]?.runnerId ?? "");
  const [candidateId, setCandidateId] = useState("");
  const [sampleCount, setSampleCount] = useState(Math.min(25, batch.runCount));
  const [progress, setProgress] = useState<TeamComparisonProgress | null>(null);
  const [report, setReport] = useState<TeamComparisonResult | null>(null);
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null);

  const candidate = savedUmas.find(uma => uma.id === candidateId);
  const canCompareTeam = selectedTeam && selectedTeam.members.length >= 2 && selectedTeam.members.length < batch.setup.runners.length;
  const options = canCompareTeam && slotId ? savedUmas.filter(uma => uma.id !== slotId).map(uma => ({
    uma, blocker: getTeamCandidateBlocker(batch.setup, slotId, uma),
  })) : [];
  const allowedCandidates = options.filter(option => option.blocker === null);
  const valid = allowedCandidates.some(option => option.uma.id === candidateId);
  const running = progress !== null;
  const locked = busy || running;
  const sampleOptions = [...new Set([25, 100, Math.min(batch.runCount, 100)].filter(count => count <= batch.runCount))].sort((a, b) => a - b);

  function reset() {
    setReport(null);
    setMessage("");
  }

  useEffect(() => {
    const key = getDefaultTeam(teams);
    setTeamKey(key);
    setSlotId(teams.find(team => team.key === key)?.members[0]?.runnerId ?? "");
    setCandidateId("");
    setSampleCount(Math.min(25, batch.runCount));
    setProgress(null);
    setReport(null);
    setMessage("");
    return () => { controller.current?.abort(); controller.current = null; };
  }, [batch, teams]);

  useEffect(() => { if (busy) controller.current?.abort(); }, [busy]);
  useEffect(() => {
    // A changed or deleted library entry should not show the previous build’s result.
    controller.current?.abort();
    reset();
    if (candidateId && !candidate) setCandidateId("");
  }, [candidateId, candidate]);

  async function run() {
    if (controller.current || locked || !candidate || !valid) return;
    const abort = new AbortController();
    controller.current = abort;
    reset();
    setProgress({ completed: 0, total: sampleCount });
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      const next = await compareTeamMember(batch, catalog, slotId, candidate, sampleCount, {
        signal: abort.signal,
        onProgress: value => { if (controller.current === abort) setProgress(value); },
      });
      if (controller.current === abort && !abort.signal.aborted) setReport(next);
    } catch (error) {
      if (controller.current === abort) setMessage(abort.signal.aborted ? "Cancelled. No comparison saved." : error instanceof Error ? error.message : "Comparison failed.");
    } finally {
      if (controller.current === abort) { controller.current = null; setProgress(null); }
    }
  }

  function exportReport() {
    if (!report) return;
    const blob = new Blob([JSON.stringify({ version: 1, kind: "team-comparison", provenance: simulationProvenance, ...report }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "umasim-team-comparison.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="team-analysis" aria-label="Team analysis">
    <header>
      <h3>Team results</h3>
      <p>{batch.runCount} races · {isCmTeamField(batch.setup) ? "3 teams of 3" : "Custom field"}</p>
    </header>
    {singletons.length ? <p>{singletons.length} unassigned runners race as individuals, not allies.</p> : null}
    <div className="team-analysis-summaries">
      {namedTeams.map(team => <article className="team-analysis-card" key={team.key}>
        <div className="team-analysis-title"><strong>{team.name}</strong><b>{fmt(team.winRate)}% win</b></div>
        <div className="team-analysis-metrics">
          <span>Any top 3 <b>{fmt(team.topThreeRate)}%</b></span>
          <span>Avg. best place <b>{team.averageBestPlace.toFixed(2)}</b></span>
        </div>
        <details>
          <summary>Member wins</summary>
          {team.members.map(member => <div className="team-analysis-member" key={member.runnerId}><span>{member.name}</span><b>{member.wins}/{batch.runCount}</b></div>)}
          <p>Credit for finishing first, not individual causal contribution.</p>
          <p>No member on podium: {fmt(team.podiumCountDistribution[0]! / batch.runCount * 100)}%</p>
        </details>
      </article>)}
      {singletons.length ? <details className="team-analysis-card">
        <summary>Individual opponents</summary>
        {singletons.map(team => <div className="team-analysis-member" key={team.key}><span>{team.name}</span><b>{fmt(team.winRate)}%</b></div>)}
      </details> : null}
    </div>
    <header>
      <h3>Compare a swap</h3>
      <p>Test an alternate ace or debuffer against the exact same field and seeds. Your saved builds stay unchanged.</p>
    </header>
    <div className="team-analysis-controls">
      <label>Team
        <select aria-label="Team" disabled={locked} value={teamKey} onChange={event => {
          const key = event.target.value;
          setTeamKey(key); setSlotId(namedTeams.find(team => team.key === key)?.members[0]?.runnerId ?? "");
          setCandidateId(""); reset();
        }}>
          {namedTeams.map(team => <option key={team.key} value={team.key}>{team.name}</option>)}
        </select>
      </label>
      <label>Replace member
        <select aria-label="Replace member" disabled={locked || !canCompareTeam} value={slotId} onChange={event => { setSlotId(event.target.value); setCandidateId(""); reset(); }}>
          {selectedTeam?.members.map(member => <option key={member.runnerId} value={member.runnerId}>{member.name}</option>)}
        </select>
      </label>
      <label>Alternate saved Uma
        <select aria-label="Alternate saved Uma" disabled={locked || !canCompareTeam} value={candidateId} onChange={event => { setCandidateId(event.target.value); reset(); }}>
          <option value="">Choose saved Uma</option>
          {options.map(({uma, blocker}) => <option disabled={!!blocker} key={uma.id} value={uma.id}>{uma.name} · {uma.buildName}{blocker ? " (unavailable)" : ""}</option>)}
        </select>
      </label>
      <label>Paired races
        <select aria-label="Paired races" disabled={locked} value={sampleCount} onChange={event => { setSampleCount(Number(event.target.value)); reset(); }}>
          {sampleOptions.map(count => <option key={count} value={count}>{count}</option>)}
        </select>
      </label>
    </div>
    {!canCompareTeam ? <p>Assign at least two teammates and one opponent, then run a new batch.</p> : !allowedCandidates.length ? <p>Save an alternate build that is not already racing or duplicating a teammate.</p> : null}
    <div className="team-analysis-actions">
      <button type="button" className="primary-button" disabled={locked || !canCompareTeam || !valid} onClick={() => void run()}>Compare swap</button>
      {running ? <button type="button" className="ghost-button" onClick={() => controller.current?.abort()}>Cancel</button> : null}
      {!running && report ? <button type="button" className="ghost-button" onClick={exportReport}><Download size={15}/> Export comparison</button> : null}
    </div>
    <small>{sampleCount} additional races · baseline reused · {sampleCount < 100 ? "quick estimate" : "simulation estimate"}</small>
    {progress ? <div className="team-analysis-progress">
      <progress max={progress.total} value={progress.completed} aria-label="Team comparison progress"/>
      <span>{progress.completed}/{progress.total} races</span>
    </div> : null}
    {message ? <p role="status">{message}</p> : null}
    {report ? <article className="team-analysis-card team-analysis-report" aria-label="Team swap result">
      <div className="team-analysis-title">
        <strong>Team win rate</strong>
        <b className={report.winEvidence === "benefit" ? "team-positive" : report.winEvidence === "harm" ? "team-negative" : ""}>{signed(report.teamWinDeltaPp)} pp</b>
      </div>
      <div className="team-analysis-title"><b>{fmt(report.baselineTeamWinRate)}% → {fmt(report.variantTeamWinRate)}%</b><small>{report.winEvidence === "uncertain" ? "Uncertain" : report.winEvidence === "benefit" ? "Simulated benefit" : "Simulated harm"}</small></div>
      <p>{report.originalName} → {report.candidateName}</p>
      <small>95% paired range: {signed(report.winIntervalPp[0])} to {signed(report.winIntervalPp[1])} pp · {report.winsGained} wins gained / {report.winsLost} lost · {report.seeds.length} pairs</small>
      <div className="team-analysis-metrics">
        <span>Unchanged teammates win <b>{fmt(report.baselineTeammateWinRate)}% → {fmt(report.variantTeammateWinRate)}%</b></span>
        <span>Swapped slot wins <b>{fmt(report.baselineSlotWinRate)}% → {fmt(report.candidateWinRate)}%</b></span>
        <span>Any top 3 <b>{fmt(report.baselineTopThreeRate)}% → {fmt(report.variantTopThreeRate)}%</b></span>
        <span>Avg. best place <b>{report.baselineBestPlace.toFixed(2)} → {report.variantBestPlace.toFixed(2)}</b></span>
      </div>
      <details><summary>Teammate effects</summary>
        {report.teammateDeltas.map(delta => <div className="team-analysis-member" key={delta.runnerId}><span>{delta.name}</span><b>{signed(delta.secondsSaved, 2)}s saved · {signed(delta.placesGained, 2)} places</b></div>)}
      </details>
    </article> : null}
    <details>
      <summary>How this works</summary>
      <p>Uses the last batch’s exact opponents, conditions, mood, gate and popularity for the replaced slot. The alternate keeps its own stats, strategy and skills. No opponent rematching or library changes.</p>
      <p>Team wins count first place only. The paired interval covers seed sampling, not game accuracy. Repeated swaps on the same seeds are exploratory; confirm a promising build with a fresh seed and different opponent fields.</p>
    </details>
  </section>;
}
