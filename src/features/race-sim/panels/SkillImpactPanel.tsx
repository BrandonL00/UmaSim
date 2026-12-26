import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { catalog } from "../../../data/catalog";
import { isGeneratedOpponent } from "../../../data/generatedOpponents";
import { simulationProvenance } from "../../../data/simulationProvenance";
import type { RaceBatchResult } from "../../../domain/race/engines/v1/simulateRaceBatch";
import { analyzeSkillImpact, getImpactSkillInventory, type SkillImpactProgress, type SkillImpactResult } from "../../../domain/race/skillImpact";
import "./skillImpact.css";

const allSkills = "all";
const defaultRunner = (batch: RaceBatchResult) =>
  batch.setup.runners.find(runner => !isGeneratedOpponent(runner))?.id ?? batch.runners[0]?.runnerId ?? "";
const signed = (value: number, digits: number) => {
  const fixed = value.toFixed(digits);
  return Number(fixed) === 0 ? (0).toFixed(digits) : value > 0 ? "+" + fixed : fixed;
};

export function SkillImpactPanel({ batch, busy }: { batch: RaceBatchResult; busy: boolean }) {
  const [runnerId, setRunnerId] = useState(() => defaultRunner(batch));
  const [skillId, setSkillId] = useState(allSkills);
  const [sampleCount, setSampleCount] = useState(Math.min(100, batch.runCount));
  const [progress, setProgress] = useState<SkillImpactProgress | null>(null);
  const [report, setReport] = useState<SkillImpactResult | null>(null);
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    setRunnerId(defaultRunner(batch));
    setSkillId(allSkills);
    setSampleCount(Math.min(100, batch.runCount));
    setProgress(null);
    setReport(null);
    setMessage("");
    return () => { controller.current?.abort(); controller.current = null; };
  }, [batch]);
  useEffect(() => {
    if (busy) controller.current?.abort();
  }, [busy]);

  const runner = batch.runners.find(candidate => candidate.runnerId === runnerId);
  const { modeled, excluded, unmapped } = getImpactSkillInventory(batch, catalog, runnerId);
  const sampleOptions = [...new Set([25, 100, 500, batch.runCount].filter(count => count <= batch.runCount))].sort((a, b) => a - b);
  const skillCount = skillId === allSkills ? modeled.length : Number(modeled.some(skill => skill.skillId === skillId));
  const running = progress !== null;
  const locked = busy || running;
  const reset = () => { setReport(null); setMessage(""); };

  async function run() {
    if (controller.current || locked || !skillCount || !runner) return;
    const abort = new AbortController();
    controller.current = abort;
    setReport(null);
    setMessage("");
    setProgress({ completed: 0, total: skillCount * sampleCount, skillName: "Preparing" });
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      const next = await analyzeSkillImpact(batch, catalog, runnerId, sampleCount, {
        signal: abort.signal,
        skillId: skillId === allSkills ? undefined : skillId,
        onProgress: value => { if (controller.current === abort) setProgress(value); },
      });
      if (controller.current === abort && !abort.signal.aborted) setReport(next);
    } catch (error) {
      if (controller.current === abort) setMessage(abort.signal.aborted ? "Cancelled. No partial ranking saved." : error instanceof Error ? error.message : "Analysis failed.");
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setProgress(null);
      }
    }
  }

  function exportReport() {
    if (!report) return;
    const blob = new Blob([JSON.stringify({ version: 1, kind: "skill-impact", provenance: simulationProvenance, ...report }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "umasim-skill-impact.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="skill-impact" aria-label="Skill impact">
      <div className="skill-impact-heading">
        <h3>Skill Impact</h3>
        <p>Remove one skill at a time using the last batch&apos;s field and seeds.</p>
      </div>
      <div className="skill-impact-controls">
        <label>Uma
          <select value={runnerId} disabled={locked} onChange={event => { setRunnerId(event.target.value); setSkillId(allSkills); reset(); }}>
            {batch.setup.runners.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}{isGeneratedOpponent(candidate) ? " (Generated)" : candidate.buildName ? " · " + candidate.buildName : ""}</option>)}
          </select>
        </label>
        <label>Skills
          <select value={skillId} disabled={locked || !modeled.length} onChange={event => { setSkillId(event.target.value); reset(); }}>
            <option value={allSkills}>All modeled skills ({modeled.length})</option>
            {modeled.map(skill => <option key={skill.skillId} value={skill.skillId}>{skill.skillName}</option>)}
          </select>
        </label>
        <label>Races per skill
          <select value={sampleCount} disabled={locked} onChange={event => { setSampleCount(Number(event.target.value)); reset(); }}>
            {sampleOptions.map(count => <option key={count} value={count}>{count}</option>)}
          </select>
        </label>
      </div>
      <div className="skill-impact-actions">
        <button type="button" className="primary-button" disabled={locked || !skillCount} onClick={() => void run()}>Measure Impact</button>
        {progress ? <button type="button" className="ghost-button" onClick={() => controller.current?.abort()}>Cancel</button> : null}
        {!running && report ? <button type="button" className="ghost-button" onClick={exportReport}><Download size={15}/> Export</button> : null}
      </div>
      <small>{skillCount * sampleCount} additional races · baseline reused{sampleCount < 100 ? " · quick estimate" : ""}</small>
      {batch.setup.runners.length < 2 ? <p className="skill-impact-note">Add opponents for meaningful win-rate comparisons.</p> : null}
      {excluded.length || unmapped.length ? <details className="skill-impact-exclusions">
        <summary>{excluded.length + unmapped.length} unmodeled skills excluded</summary>
        <ul>{excluded.map(skill => <li key={skill.skillId}>{skill.skillName}</li>)}{unmapped.map((name, i) => <li key={i}>{name} (unmapped)</li>)}</ul>
      </details> : null}
      {!modeled.length ? <p className="skill-impact-note">No modeled skills for this Uma.</p> : null}
      {progress ? <div className="skill-impact-progress">
        <progress max={progress.total} value={progress.completed} aria-label="Skill impact progress" />
        <span>{progress.completed}/{progress.total} races · {progress.skillName}</span>
      </div> : null}
      {message ? <p role="status" className="skill-impact-note">{message}</p> : null}
      {report ? <>
        <div className="skill-impact-baseline">
          <span>Baseline win rate <strong>{report.baselineWinRate.toFixed(1)}%</strong></span>
          <span>{report.seeds.length} pairs / skill</span>
          <small>One win = {(100 / report.seeds.length).toFixed(1)} pp · simulated estimate</small>
        </div>
        <div className="skill-impact-results">
          {report.rows.map(row => (
            <article className="skill-impact-row" key={row.skillId}>
              <div className="skill-impact-row-head">
                <strong>{row.skillName}{row.partial ? <small className="impact-partial"> (partial)</small> : null}{row.sourceOnly ? <small className="impact-partial"> (source-only)</small> : null}</strong>
                <b className={row.winEvidence === "benefit" ? "impact-positive" : row.winEvidence === "harm" ? "impact-negative" : ""}>{signed(row.winImpactPp, 1)} pp</b>
              </div>
              <div className="skill-impact-evidence"><span>{row.winEvidence === "uncertain" ? "Uncertain" : row.winEvidence === "benefit" ? "Simulated benefit" : "Simulated harm"}</span><small>95% range: {signed(row.winIntervalPp[0], 1)} to {signed(row.winIntervalPp[1], 1)} pp</small></div>
              <div className="skill-impact-metrics">
                <span>Without <b>{row.winRateWithout.toFixed(1)}%</b></span>
                <span>Time saved <b>{signed(row.secondsSaved, 2)}s</b></span>
                <span>Places gained <b>{signed(row.placesGained, 2)}</b></span>
                <span>Activated <b>{row.activationRate.toFixed(0)}%</b></span>
              </div>
              <small>{row.winsGained} wins gained · {row.winsLost} wins lost with skill</small>
            </article>
          ))}
        </div>
      </> : null}
      <details className="skill-impact-exclusions">
        <summary>How to read results</summary>
        <p>Positive values favor keeping the skill. pp = percentage points of simulated win rate. Removing an upgraded skill does not restore its lower rank.</p>
        <p>The conservative 95% range reflects paired seed sampling only, not game accuracy. If it crosses zero, evidence is inconclusive. Each interval is for one skill, not the entire ranking. V4 isolates random draws by event; older engines can change unrelated rolls when removing skills. Different race states still change which events happen. Partial skills only measure implemented behavior. Source-only skills use shared source rules without a confirmed Global override. Rerun larger batches and different fields to check stability.</p>
      </details>
    </section>
  );
}
