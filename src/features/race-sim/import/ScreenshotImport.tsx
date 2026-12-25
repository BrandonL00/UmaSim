import { useEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import {
  emptyScreenshotDraft, parseScreenshotText, matchScreenshotCard, mergeScreenshotDraft, screenshotAptitudes, screenshotDraftJson,
  screenshotDraftMissing, screenshotStats, type ScreenshotDraft,
} from "../../../data/screenshotImport";
import "./screenshotImport.css";

const labels: Record<string, string> = {
  speed: "Speed", stamina: "Stamina", power: "Power", guts: "Guts", wit: "Wit",
  turf: "Turf", dirt: "Dirt", sprint: "Sprint", mile: "Mile", medium: "Medium", long: "Long",
  front: "Front Runner", pace: "Pace Chaser", late: "Late Surger", end: "End Closer",
};
const grades = ["G","F","E","D","C","B","A","S"];
const maxFileBytes = 12 * 1024 * 1024;
const maxPixels = 24_000_000;

export function ScreenshotImport({ onUseJson, hasRawJson }: {
  onUseJson: (json: string) => void;
  hasRawJson: boolean;
}) {
  const [draft, setDraft] = useState<ScreenshotDraft>(emptyScreenshotDraft);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [rawText, setRawText] = useState("");
  const [confidence, setConfidence] = useState<number | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [complete, setComplete] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); }, []);
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function update<K extends keyof ScreenshotDraft>(key: K, value: ScreenshotDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }));
    setReviewed(false);
  }

  async function scan(next: File, append = false) {
    const previous = draft;
    const previousComplete = complete;
    active.current?.abort();
    const job = new AbortController();
    active.current = job;
    const current = () => active.current === job && !job.signal.aborted;
    setError(""); setProgress(""); setRawText(""); setConfidence(null);
    setReviewed(false);
    if (!append) { setComplete(false); setDraft(emptyScreenshotDraft()); setFile(null); }
    if (!["image/png", "image/jpeg", "image/webp"].includes(next.type) || next.size === 0 || next.size > maxFileBytes) {
      setError("Choose a non-empty PNG, JPEG or WebP up to 12 MB.");
      setBusy(false);
      return;
    }
    setBusy(true); setProgress("Opening image…");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const bitmap = await createImageBitmap(next);
      const pixels = bitmap.width * bitmap.height;
      if (!current()) { bitmap.close(); return; }
      if (!pixels || pixels > maxPixels) { bitmap.close(); throw new Error("Image is too large (24 megapixels max)."); }
      // Convert locally to PNG so browser-supported WebP decodes consistently.
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      try {
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Unable to open screenshot.");
        context.drawImage(bitmap, 0, 0);
      } finally { bitmap.close(); }
      const png = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Unable to decode screenshot.")), "image/png")
      );
      if (!current()) return;
      setFile(next); setProgress("Loading OCR…");
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("OCR timed out. Retry or complete the fields manually.")), 90_000);
      });
      const result = await Promise.race([
        (async () => {
          const { recognizeScreenshot } = await import("./screenshotOcr");
          return recognizeScreenshot(png, job.signal, status => { if (current()) setProgress(status); });
        })(),
        timeout,
      ]);
      if (!current()) return;
      setRawText(result.text);
      setConfidence(result.confidence);
      // OCR confidence applies to the overall scan; only offer conservative
      // candidates, not assertions of accuracy.
      const parsed = parseScreenshotText(result.text);
      screenshotStats.forEach((key, index) => {
        const candidate = result.statCandidates[index];
        if (candidate) parsed.stats[key] = parsed.stats[key] && parsed.stats[key] !== candidate ? "" : candidate;
      });
      const card = matchScreenshotCard(result.cardText);
      if (card && !parsed.character) { parsed.character = card.character; parsed.variant = card.variant; }
      if (append) {
        const merged = mergeScreenshotDraft(previous, parsed);
        setDraft(merged.draft);
        if (merged.conflicts.length) setError(`Different readings: ${merged.conflicts.join(", ")}. Previous fields kept; check that both images show the same build.`);
      } else setDraft(parsed);
      setComplete(true);
      if (!result.text.trim()) setError("No readable text. Fill the fields manually or try a clearer screenshot.");
    } catch (err) {
      if (!current()) return;
      setError(err instanceof Error ? err.message : "OCR failed. Retry or complete the fields manually.");
      setComplete(append ? previousComplete : Boolean(next));
      job.abort();
    } finally {
      if (timer) clearTimeout(timer);
      if (active.current === job) { setBusy(false); setProgress(""); }
    }
  }

  function clear() {
    active.current?.abort(); active.current = null;
    setFile(null); setDraft(emptyScreenshotDraft()); setRawText(""); setConfidence(null);
    setComplete(false); setReviewed(false); setBusy(false); setError(""); setProgress("");
  }

  const missing = screenshotDraftMissing(draft);
  return (
    <section className="screenshot-import" aria-label="Screenshot import">
      <h3><ImagePlus size={17} aria-hidden="true" /> Import Screenshot</h3>
      <label className="screenshot-file-label">
        <span>Choose Uma screenshot (new draft)</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
          const next = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (next) void scan(next);
        }} />
      </label>
      <small>PNG/JPEG/WebP · English OCR · image stays in your browser.</small>
      {preview && <img className="screenshot-preview" src={preview} alt="Selected Uma screenshot" />}
      {busy && <p role="status">{progress}</p>}
      {error && <p role="alert" className="form-message error">{error}</p>}
      {(file || busy || complete || error) && <div className="screenshot-actions">
        {file && !busy && <button className="ghost-button" onClick={() => void scan(file, complete)} type="button">Retry OCR</button>}
        <button className="ghost-button" onClick={clear} type="button">{busy ? "Cancel" : "Clear"}</button>
      </div>}
      {complete && !busy && <div className="screenshot-review">
        <h4>Review Screenshot</h4>
        <label className="screenshot-file-label">Add another screenshot of the same build
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
            const next = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (next) void scan(next, true);
          }} />
        </label>
        <small>{confidence !== null ? `OCR confidence: ${Math.round(confidence)}% (overall, not field accuracy). ` : ""}Correct all values. Scroll or check other screenshots for skills not visible here.</small>
        <div className="screenshot-fields">
          <label>Character<input value={draft.character} onChange={e => update("character", e.target.value)} placeholder="Character name" /></label>
          <label>Outfit / variant<input placeholder="Exact outfit if multiple cards" value={draft.variant} onChange={e => update("variant", e.target.value)} /></label>
          <label>Build name<input value={draft.buildName} onChange={e => update("buildName", e.target.value)} /></label>
          <label>Strategy<select value={draft.strategy} onChange={e => update("strategy", e.target.value)}><option value="">Select</option>{["front","pace","late","end"].map(key => <option key={key} value={key}>{labels[key]}</option>)}</select></label>
          <label>Unique skill level<select value={draft.uniqueSkillLevel} onChange={e => update("uniqueSkillLevel", e.target.value)}><option value="">Select</option>{[1,2,3,4,5,6].map(level => <option key={level}>{level}</option>)}</select></label>
        </div>
        <h4>Stats</h4>
        <div className="screenshot-fields">
          {screenshotStats.map(key => <label key={key}>{labels[key]}<input type="number" min="1" max="2000" value={draft.stats[key]} placeholder="Unread" onChange={e => update("stats", { ...draft.stats, [key]: e.target.value })} /></label>)}
        </div>
        <h4>Aptitudes</h4>
        <div className="screenshot-fields">
          {screenshotAptitudes.map(key => <label key={key}>{labels[key]} aptitude<select value={draft.aptitudes[key]} onChange={e => update("aptitudes", { ...draft.aptitudes, [key]: e.target.value })}><option value="">Unread</option>{grades.map(grade => <option key={grade}>{grade}</option>)}</select></label>)}
        </div>
        <label>Skills (one name per line)
          <textarea rows={4} value={draft.skills} onChange={e => update("skills", e.target.value)} placeholder="Enter all owned skills shown in your screenshot(s)." />
        </label>
        {rawText && <details><summary>OCR text</summary><pre>{rawText}</pre></details>}
        <p className="screenshot-missing" role="status">{missing.length ? `Missing or invalid: ${missing.join(", ")}` : "Required fields complete."}</p>
        <label className="screenshot-confirm"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} /> I checked all values and the skill list.</label>
        {hasRawJson && <small>Using these fields replaces the current JSON draft.</small>}
        <button className="primary-button" type="button" disabled={missing.length > 0 || !reviewed} onClick={() => onUseJson(screenshotDraftJson(draft))}>Use in JSON</button>
        <small>Then select Import JSON to save. Existing character and skill matching still applies.</small>
      </div>}
    </section>
  );
}
