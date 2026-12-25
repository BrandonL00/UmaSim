import { useEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import {
  emptyScreenshotDraft, mergeScreenshotDraft, screenshotAptitudes, screenshotDraftJson,
  screenshotDraftMissing, screenshotRankChoices, screenshotStats, type ScreenshotDraft,
} from "../../../data/screenshotImport";
import "./screenshotImport.css";

const labels: Record<string, string> = {
  speed: "Speed", stamina: "Stamina", power: "Power", guts: "Guts", wit: "Wit",
  turf: "Turf", dirt: "Dirt", sprint: "Sprint", mile: "Mile", medium: "Medium", long: "Long",
  front: "Front Runner", pace: "Pace Chaser", late: "Late Surger", end: "End Closer",
};
const grades = ["G", "F", "E", "D", "C", "B", "A", "S"];
const maxFileBytes = 12 * 1024 * 1024;
const maxFiles = 8;
const skillNames = (value: string) => value.split(/\r?\n/).map(skill => skill.trim()).filter(Boolean);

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
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [unresolvedSkills, setUnresolvedSkills] = useState<string[]>([]);
  const [coverageComplete, setCoverageComplete] = useState<boolean | undefined>();
  const [rawText, setRawText] = useState("");
  const [confidence, setConfidence] = useState<number | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [complete, setComplete] = useState(false);
  const [expanded, setExpanded] = useState(false);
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
    setReviewed(false);
  }

  function cancel() {
    active.current?.abort();
    active.current = null;
    setBusy(false);
    setProgress("");
    setReviewed(false);
  }

  function clear() {
    cancel();
    setFiles([]); setRetryFiles([]); setComposite(null);
    setDraft(emptyScreenshotDraft()); setScanned(emptyScreenshotDraft());
    setRawText(""); setConfidence(null); setWarnings([]); setUnresolvedSkills([]);
    setCoverageComplete(undefined); setComplete(false); setExpanded(false); setError("");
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
    setReviewed(false);
    setError(""); setBusy(false);
    if (next.length > maxFiles) { setError(`Choose up to ${maxFiles} screenshots.`); return; }
    if (next.some(file => !["image/png", "image/jpeg", "image/webp"].includes(file.type) || !file.size || file.size > maxFileBytes)) {
      setError("Choose non-empty PNG, JPEG or WebP images up to 12 MB each.");
      return;
    }
    setRetryFiles(next);
    setBusy(true); setProgress("Opening images…");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // The batch API owns decoding and pixel bounds; pass original File blobs.
      setProgress("Loading OCR…");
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
      setFiles(next); setComposite(result.composite);
      setRawText(result.rawText); setConfidence(result.confidence);
      setWarnings(result.warnings); setUnresolvedSkills(result.unresolvedSkills);
      setCoverageComplete(result.coverageComplete);
      setScanned(append ? mergeScreenshotDraft(previousScan, recognized).draft : recognized); setDraft(parsed); setComplete(true);
      setExpanded(screenshotDraftMissing(parsed).some(field => field !== "Build name" && field !== "Strategy") || result.unresolvedSkills.length > 0);
      if (!result.rawText.trim() && !parsed.character && !parsed.skills) setError("No readable text. Fill the fields manually or try clearer screenshots.");
    } catch (err) {
      if (!current()) return;
      setError(err instanceof Error ? err.message : "OCR failed. Retry or complete the fields manually.");
      if (!append) { setFiles(next); setComplete(true); setExpanded(true); }
      job.abort();
    } finally {
      if (timer) clearTimeout(timer);
      if (active.current === job) { setBusy(false); setProgress(""); }
    }
  }

  const missing = screenshotDraftMissing(draft);
  const needsFields = missing.some(field => field !== "Build name" && field !== "Strategy");
  const skillsNeedReview = coverageComplete !== true || unresolvedSkills.length > 0;
  return (
    <section className="screenshot-import" aria-label="Screenshot import">
      <h3><ImagePlus size={17} aria-hidden="true" /> Import Screenshot</h3>
      <label className="screenshot-file-label">
        <span>{complete ? "Add screenshots of the same build" : "Choose Uma screenshots"}</span>
        <input ref={fileInput} type="file" multiple disabled={busy} accept="image/png,image/jpeg,image/webp" onChange={event => {
          const selected = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (selected.length) void scan([...files, ...selected]);
        }} />
      </label>
      <small>PNG/JPEG/WebP · Select overlapping skill-list screenshots · Images stay in your browser.</small>
      {files.length > 0 && <small>{files.length} screenshot{files.length === 1 ? "" : "s"} scanned</small>}
      {busy && <p role="status">{progress}</p>}
      {error && <p role="alert" className="form-message error">{error}</p>}
      {(retryFiles.length > 0 || files.length > 0 || busy || complete || error) && <div className="screenshot-actions">
        {retryFiles.length > 0 && !busy && <button className="ghost-button" onClick={() => void scan(retryFiles)} type="button">Retry OCR</button>}
        {busy ? <button className="ghost-button" onClick={cancel} type="button">Cancel</button> : <button className="ghost-button" onClick={clear} type="button">New import</button>}
      </div>}
      {complete && !busy && <div className="screenshot-review">
        <h4>Review Screenshot{files.length > 1 ? "s" : ""}</h4>
        <div className="screenshot-summary">
          <strong>{draft.character || "Character unread"}{draft.variant ? ` · ${draft.variant}` : ""}</strong>
          <span>{screenshotStats.map(key => `${labels[key]} ${draft.stats[key] || "?"}`).join(" · ")}</span>
          <span>{skillNames(draft.skills).length} detected/entered skills{draft.uniqueSkillLevel ? ` · Unique Lv ${draft.uniqueSkillLevel}` : ""}</span>
        </div>
        {warnings.length > 0 && <ul className="screenshot-warnings">{warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>}
        {unresolvedSkills.length > 0 && <div className="screenshot-warnings"><strong>Review unmatched skills</strong><ul>{unresolvedSkills.map((skill, i) => {
          const choices = screenshotRankChoices(skill);
          const addName = (name: string) => {
            const base = (value: string) => value.replace(/\s*[○◎]$/,"").trim().toLocaleLowerCase();
            const current = choices.length ? skillNames(draft.skills).filter(s => base(s)!==base(name)) : skillNames(draft.skills);
            update("skills", [...new Set([...current,name])].join("\n"));
            setUnresolvedSkills(current => current.filter((_, index) => index !== i));
          };
          return <li key={i}>{skill}{choices.length ? <span className="screenshot-actions">{choices.map(choice => <button key={choice} type="button" className="ghost-button" onClick={() => addName(choice)}>{choice}</button>)}</span> : !/^Unread tile|^Rank uncertain:/i.test(skill) && <button type="button" className="ghost-button" onClick={() => addName(skill)}>Use name</button>}</li>;
        })}</ul><small>Choose the visible rank or correct the name. Unknown names stay in the build but do not affect races.</small></div>}
        {preview && <details><summary>{composite ? "Stitched screenshot preview" : "Screenshot preview"}</summary><img className="screenshot-preview" src={preview} alt={composite ? "Combined screenshot regions" : "Selected Uma screenshot"} /></details>}
        <div className="screenshot-fields">
          <label>Build name<input value={draft.buildName} onChange={e => update("buildName", e.target.value)} placeholder="Name this build" /></label>
          <label>Strategy<select value={draft.strategy} onChange={e => update("strategy", e.target.value)}><option value="">Select</option>{["front", "pace", "late", "end"].map(key => <option key={key} value={key}>{labels[key]}</option>)}</select></label>
        </div>
        <details open={expanded || needsFields} onToggle={event => setExpanded(event.currentTarget.open)}>
          <summary>{needsFields ? "Complete missing fields" : "Review / edit recognized fields"}</summary>
          <div className="screenshot-review">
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
          </div>
        </details>
        {coverageComplete !== true && <div className="screenshot-coverage" role="status">
          <strong>Skill list may be incomplete</strong>
          <span>Some skills may be missing. Add overlapping screenshots or enter the missing skills below.</span>
          {files.length < maxFiles ? <button type="button" className="ghost-button" onClick={() => fileInput.current?.click()}>Add Screenshots</button>
            : <small>8-image limit reached. Complete the list below.</small>}
        </div>}
        <label>Skills (one name per line)
          <textarea rows={Math.min(12, Math.max(4, skillNames(draft.skills).length))} value={draft.skills} onChange={e => update("skills", e.target.value)} placeholder="Enter missing skills from your screenshots." />
        </label>
        {rawText && <details><summary>OCR text{confidence !== null ? ` · ${Math.round(confidence)}% overall confidence` : ""}</summary><pre>{rawText}</pre></details>}
        <p className="screenshot-missing" role="status">{missing.length ? `Missing or invalid: ${missing.join(", ")}` : "Required fields complete."}</p>
        <label className="screenshot-confirm"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} /> {skillsNeedReview ? "I checked the full in-game skill list and added any missing skills." : "I checked the build and skill list."}</label>
        {hasRawJson && <small>Saving this build replaces the current JSON draft.</small>}
        <button className="primary-button" type="button" disabled={missing.length > 0 || !reviewed} onClick={() => { if (onImportJson(screenshotDraftJson(draft))) clear(); }}>Save Uma</button>
      </div>}
    </section>
  );
}
