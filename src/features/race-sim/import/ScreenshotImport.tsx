import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Upload } from "lucide-react";
import {
  emptyScreenshotDraft, mergeScreenshotDraft, screenshotAptitudes, screenshotDraftJson,
  screenshotDraftMissing, screenshotRankChoices, screenshotStats, type ScreenshotDraft,
} from "../../../data/screenshotImport";
import { matchExactCharacterOutfit } from "../../../data/characters";
import type { ScreenshotScanProgress } from "./screenshotOcr";
import "./screenshotImport.css";

const labels: Record<string, string> = {
  speed: "Speed", stamina: "Stamina", power: "Power", guts: "Guts", wit: "Wit",
  turf: "Turf", dirt: "Dirt", sprint: "Sprint", mile: "Mile", medium: "Medium", long: "Long",
  front: "Front Runner", pace: "Pace Chaser", late: "Late Surger", end: "End Closer",
};
const styles = ["front", "pace", "late", "end"] as const;
const grades = ["G", "F", "E", "D", "C", "B", "A", "S"];
const maxFileBytes = 12 * 1024 * 1024;
const maxFiles = 8;
const skillNames = (value: string) => value.split(/\r?\n/).map(skill => skill.trim()).filter(Boolean);
const scanStages = [
  { key: "prepare", label: "Prepare" },
  { key: "details", label: "Details" },
  { key: "skills", label: "Skills" },
] as const;

function ScanProgress({ progress, onCancel }: { progress: ScreenshotScanProgress; onCancel: () => void }) {
  const step = scanStages.findIndex(stage => stage.key === progress.stage);
  const description = progress.stage === "prepare"
    ? `Opening ${progress.total} screenshot${progress.total === 1 ? "" : "s"} and preparing OCR…`
    : progress.stage === "details"
      ? `Reading image ${progress.image} of ${progress.total}…`
      : "Combining and matching skills…";
  return (
    <div className="screenshot-progress">
      <div className="screenshot-progress-heading">
        <div role="status" aria-atomic="true">
          <strong>{description}</strong>
          <small>Step {step + 1} of {scanStages.length}</small>
        </div>
        <button className="ghost-button" type="button" onClick={onCancel}>Cancel</button>
      </div>
      <ol aria-label="Scan progress" className="screenshot-progress-steps">
        {scanStages.map((stage, index) => (
          <li key={stage.key} aria-current={index === step ? "step" : undefined}
            className={index < step ? "is-done" : index === step ? "is-current" : undefined}>
            <span className="screenshot-progress-segment" aria-hidden="true" />
            <span>{stage.label}{index < step && <span className="screenshot-sr-only"> (done)</span>}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function ScreenshotImport({ onImportJson, hasRawJson }: {
  onImportJson: (json: string) => boolean;
  hasRawJson: boolean;
}) {
  const [draft, setDraft] = useState<ScreenshotDraft>(emptyScreenshotDraft);
  const [scanned, setScanned] = useState<ScreenshotDraft>(emptyScreenshotDraft);
  const [files, setFiles] = useState<File[]>([]);
  const [retryFiles, setRetryFiles] = useState<File[]>([]);
  const [composite, setComposite] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ScreenshotScanProgress | null>(null);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [unresolvedSkills, setUnresolvedSkills] = useState<string[]>([]);
  const [coverageComplete, setCoverageComplete] = useState<boolean | undefined>();
  const [rawText, setRawText] = useState("");
  const [confidence, setConfidence] = useState<number | null>(null);
  const [complete, setComplete] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [skillsExpanded, setSkillsExpanded] = useState(false);
  const [styleExpanded, setStyleExpanded] = useState(false);
  const stylePanel = useId();
  const styleButton = useRef<HTMLButtonElement>(null);
  const active = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => () => { active.current?.abort(); }, []);
  useEffect(() => {
    const source = composite ?? files[0];
    if (!source) { setPreview(""); return; }
    const url = URL.createObjectURL(source);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [composite, files]);

  function update<K extends keyof ScreenshotDraft>(key: K, value: ScreenshotDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }));
  }

  function cancel() {
    active.current?.abort();
    active.current = null;
    setBusy(false);
    setProgress(null);
  }

  function clear() {
    cancel();
    setFiles([]); setRetryFiles([]); setComposite(null);
    setDraft(emptyScreenshotDraft()); setScanned(emptyScreenshotDraft());
    setRawText(""); setConfidence(null); setWarnings([]); setUnresolvedSkills([]);
    setCoverageComplete(undefined); setComplete(false); setExpanded(false); setSkillsExpanded(false); setStyleExpanded(false); setError("");
  }

  async function scan(next: File[]) {
    if (!next.length) return;
    active.current?.abort();
    const job = new AbortController();
    active.current = job;
    const current = () => active.current === job && !job.signal.aborted;
    const append = complete;
    const previous = draft;
    const previousScan = scanned;
    setError(""); setBusy(false);
    if (next.length > maxFiles) { setError(`Choose up to ${maxFiles} screenshots.`); return; }
    if (next.some(file => !["image/png", "image/jpeg", "image/webp"].includes(file.type) || !file.size || file.size > maxFileBytes)) {
      setError("Choose non-empty PNG, JPEG or WebP images up to 12 MB each.");
      return;
    }
    setRetryFiles(next);
    setBusy(true); setProgress({stage:"prepare",total:next.length});
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // The batch API owns decoding and pixel bounds; pass original File blobs.
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("OCR timed out. Retry or complete the fields manually.")), 90_000 * next.length);
      });
      const result = await Promise.race([
        (async () => {
          const { recognizeScreenshots } = await import("./screenshotOcr");
          return recognizeScreenshots(next, job.signal, status => { if (current()) setProgress(status); });
        })(),
        timeout,
      ]);
      if (!current()) return;
      const recognized = { ...result.draft, buildName: "" };
      let parsed = recognized;
      if (append) {
        const merged = mergeScreenshotDraft(previousScan, recognized);
        if (merged.conflicts.length) {
          setError(`Different readings: ${merged.conflicts.join(", ")}. Previous draft kept; check that every screenshot shows the same build.`);
          setRetryFiles([]);
          return;
        }
        parsed = merged.draft;
        // A re-scan is not an edit: preserve corrected and deliberately cleared
        // fields, including user-entered build name and strategy.
        for (const key of ["character", "variant", "buildName", "strategy", "uniqueSkillLevel"] as const) {
          if (previous[key] !== previousScan[key]) parsed[key] = previous[key];
        }
        for (const key of screenshotStats) if (previous.stats[key] !== previousScan.stats[key]) parsed.stats[key] = previous.stats[key];
        for (const key of screenshotAptitudes) if (previous.aptitudes[key] !== previousScan.aptitudes[key]) parsed.aptitudes[key] = previous.aptitudes[key];
        // If skills were manually edited, retain those changes and append only
        // new detections (don't restore manually removed skills from the old scan).
        if (previous.skills !== previousScan.skills) {
          const priorDetected = new Set(skillNames(previousScan.skills));
          parsed.skills = [...new Set([...skillNames(previous.skills), ...skillNames(recognized.skills).filter(skill => !priorDetected.has(skill))])].join("\n");
        }
      }
      setFiles(next); setComposite(result.composite); setRetryFiles([]);
      setRawText(result.rawText); setConfidence(result.confidence);
      setWarnings(result.warnings); setUnresolvedSkills(result.unresolvedSkills);
      setCoverageComplete(result.coverageComplete);
      setScanned(append ? mergeScreenshotDraft(previousScan, recognized).draft : recognized); setDraft(parsed); setComplete(true);
      setExpanded(screenshotDraftMissing(parsed).some(field => field !== "Build name" && field !== "Strategy"));
      if (!result.rawText.trim() && !parsed.character && !parsed.skills) setError("No readable text. Fill the fields manually or try clearer screenshots.");
    } catch (err) {
      if (!current()) return;
      setError(err instanceof Error ? err.message : "OCR failed. Retry or complete the fields manually.");
      if (!append) { setFiles(next); setComplete(true); setExpanded(true); }
      job.abort();
    } finally {
      if (timer) clearTimeout(timer);
      if (active.current === job) { setBusy(false); setProgress(null); }
    }
  }

  const missing = screenshotDraftMissing(draft);
  const needsFields = missing.some(field => field !== "Build name" && field !== "Strategy");
  const skillCount = skillNames(draft.skills).length;
  const outfit = matchExactCharacterOutfit(draft.character, draft.variant)?.outfitTitle ?? draft.variant;
  const missingDetails = missing.filter(field => field !== "Build name" && field !== "Strategy");
  return (
    <section className="screenshot-import" aria-label="Screenshot import">
      <div className="screenshot-upload">
        <input ref={fileInput} type="file" multiple hidden disabled={busy} accept="image/png,image/jpeg,image/webp" onChange={event => {
          const selected = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (selected.length) void scan([...files, ...selected]);
        }} />
        <div className="screenshot-upload-buttons">
          <button type="button" className={complete ? "ghost-button" : "primary-button"} disabled={busy || files.length >= maxFiles}
            onClick={() => fileInput.current?.click()}><Upload size={17} aria-hidden="true" />
            {complete ? "Add Screenshots" : "Choose Screenshots"}</button>
          {complete && !busy && <button className="ghost-button" onClick={clear} type="button">New Import</button>}
        </div>
        <small>{files.length > 0 ? `${files.length} of ${maxFiles} screenshots · Same build only` : "PNG, JPEG or WebP · Up to 8 images"}</small>
        {!complete && <small>Upload the detail and overlapping skill screens. Images stay on your device.</small>}
        {files.length >= maxFiles && <small>Image limit reached.</small>}
      </div>
      {busy && progress && <ScanProgress progress={progress} onCancel={cancel} />}
      {error && <p role="alert" className="form-message error">{error}</p>}
      {!busy && (retryFiles.length > 0 || (!complete && error)) && <div className="screenshot-actions">
        {retryFiles.length > 0 && !busy && <button className="ghost-button" onClick={() => void scan(retryFiles)} type="button">Retry Scan</button>}
        {!complete && <button className="ghost-button" onClick={clear} type="button">New Import</button>}
      </div>}
      {complete && !busy && <div className="screenshot-review">
        <div className="screenshot-summary">
          <strong>{draft.character || "Character unread"}</strong>
          {outfit && <small>{outfit}</small>}
          <div className="screenshot-stat-grid">
            {screenshotStats.map(key => <div key={key}><span>{labels[key]}</span><b>{draft.stats[key] || "?"}</b></div>)}
          </div>
          <small>{draft.uniqueSkillLevel ? `Unique Lv ${draft.uniqueSkillLevel}` : "Unique level unread"} · {skillCount} skills</small>
        </div>
        <details className="screenshot-disclosure" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
          <summary><span>Details {needsFields ? <small className="screenshot-alert-tag">Needs attention</small> : warnings.length > 0 && <small className="screenshot-alert-tag">Review suggested</small>}</span><ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="screenshot-disclosure-body">
            {needsFields && <p className="screenshot-missing" role="status">Missing or invalid: {missingDetails.join(", ")}</p>}
            {warnings.length > 0 && <ul className="screenshot-warnings">{warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>}
            <div className="screenshot-fields">
              <label>Character<input value={draft.character} onChange={e => update("character", e.target.value)} placeholder="Character name" /></label>
              <label>Outfit / variant<input placeholder="Exact outfit if multiple cards" value={draft.variant} onChange={e => update("variant", e.target.value)} /></label>
              <label>Unique skill level<select value={draft.uniqueSkillLevel} onChange={e => update("uniqueSkillLevel", e.target.value)}><option value="">Select</option>{[1, 2, 3, 4, 5, 6].map(level => <option key={level}>{level}</option>)}</select></label>
            </div>
            <h4>Stats</h4>
            <div className="screenshot-fields">
              {screenshotStats.map(key => <label key={key}>{labels[key]}<input type="number" min="1" max="2000" value={draft.stats[key]} placeholder="Unread" onChange={e => update("stats", { ...draft.stats, [key]: e.target.value })} /></label>)}
            </div>
            <h4>Aptitudes</h4>
            <div className="screenshot-fields">
              {screenshotAptitudes.map(key => <label key={key}>{labels[key]} aptitude<select value={draft.aptitudes[key]} onChange={e => update("aptitudes", { ...draft.aptitudes, [key]: e.target.value })}><option value="">Unread</option>{grades.map(grade => <option key={grade}>{grade}</option>)}</select></label>)}
            </div>
            {preview && <details className="screenshot-preview-disclosure"><summary>{composite ? "Stitched screenshot preview" : "Screenshot preview"}</summary><img className="screenshot-preview" src={preview} alt={composite ? "Combined screenshot regions" : "Selected Uma screenshot"} /></details>}
            {rawText && <details className="screenshot-preview-disclosure"><summary>OCR text{confidence !== null ? ` · ${Math.round(confidence)}% confidence` : ""}</summary><pre>{rawText}</pre></details>}
          </div>
        </details>
        {(coverageComplete !== true || unresolvedSkills.length > 0) && <div className="screenshot-coverage" role="status">
          {coverageComplete !== true && <strong>Skill list may be incomplete</strong>}
          {unresolvedSkills.length > 0 && <strong>{unresolvedSkills.length} unmatched or uncertain skill{unresolvedSkills.length === 1 ? "" : "s"}</strong>}
          <span>Review Skills or add overlapping screenshots. Unmapped skills won't affect races.</span>
        </div>}
        <details className="screenshot-disclosure" open={skillsExpanded} onToggle={event => setSkillsExpanded(event.currentTarget.open)}>
          <summary><span>Review Skills <small>· Optional · {skillCount}</small></span><ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="screenshot-disclosure-body">
            {unresolvedSkills.length > 0 && <div className="screenshot-warnings"><strong>Unmatched skills</strong><ul>{unresolvedSkills.map((skill, i) => {
              const choices = screenshotRankChoices(skill);
              const addName = (name: string) => {
                const base = (value: string) => value.replace(/\s*[○◎]$/,"").trim().toLocaleLowerCase();
                const current = choices.length ? skillNames(draft.skills).filter(s => base(s)!==base(name)) : skillNames(draft.skills);
                update("skills", [...new Set([...current,name])].join("\n"));
                setUnresolvedSkills(current => current.filter((_, index) => index !== i));
              };
              return <li key={i}>{skill}{choices.length ? <span className="screenshot-actions">{choices.map(choice => <button key={choice} type="button" className="ghost-button" onClick={() => addName(choice)}>{choice}</button>)}</span> : !/^Unread tile|^Rank uncertain:/i.test(skill) && <button type="button" className="ghost-button" onClick={() => addName(skill)}>Use name</button>}</li>;
            })}</ul><small>Choose the visible rank or correct the name. Unknown names stay in the build but do not affect races.</small></div>}
            <label>Skills (one name per line)
              <textarea rows={Math.min(10, Math.max(3, skillCount))} value={draft.skills} onChange={e => update("skills", e.target.value)} placeholder="Enter missing skills." />
            </label>
          </div>
        </details>
        <label>Build name<input value={draft.buildName} onChange={e => update("buildName", e.target.value)} placeholder="Name this build" /></label>
        <button ref={styleButton} type="button" className="ghost-button screenshot-style-toggle" aria-expanded={styleExpanded} aria-controls={stylePanel}
          onClick={() => setStyleExpanded(open => !open)}>
          <span>{draft.strategy ? labels[draft.strategy] : "Select Style"}</span>
          {draft.strategy ? <Check size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
        <div id={stylePanel} className="screenshot-style-panel" role="group" aria-label="Running style" hidden={!styleExpanded}>
          {styles.map(style => <button key={style} type="button" className="ghost-button" aria-pressed={draft.strategy === style} aria-label={labels[style]}
            onClick={() => { update("strategy", style); setStyleExpanded(false); styleButton.current?.focus(); }}>{style[0].toUpperCase() + style.slice(1)}</button>)}
        </div>
        {missing.length > 0 && <p className="screenshot-missing" role="status">{needsFields ? "Complete the missing details." : !draft.buildName.trim() && !draft.strategy ? "Enter a build name and select a style." : !draft.buildName.trim() ? "Enter a build name." : "Select a style."}</p>}
        {hasRawJson && <small>Saving this build replaces the current JSON draft.</small>}
        <button className="primary-button screenshot-save" type="button" disabled={missing.length > 0} onClick={() => { if (onImportJson(screenshotDraftJson(draft))) clear(); }}>Save Uma</button>
      </div>}
    </section>
  );
}
