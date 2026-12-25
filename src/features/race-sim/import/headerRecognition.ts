import type { Worker } from "tesseract.js";
import { PSM } from "tesseract.js";
import { characterTemplates } from "../../../data/characters";
import { matchScreenshotCard, screenshotAptitudes, screenshotStats } from "../../../data/screenshotImport";
import { characterCrop, locateStatHeader, statNumberCrops } from "./statCrop";
import model from "./aptitudeModel.json";

type Aptitude = typeof screenshotAptitudes[number];
type Bounds = NonNullable<ReturnType<typeof locateStatHeader>>;
const centers = [.124, .184, .244].flatMap((y, row) =>
  [.366, .554, .743, .932].slice(0, row === 0 ? 2 : 4).map(x => [x, y]));

/** Features identical to scripts/train-aptitudes.py. Spatial means capture
 * glyph structure; foreground quantiles distinguish grade colors. */
export function gradeFeatures(rgb: readonly number[]) {
  if (rgb.length !== 15 * 15 * 3) return null;
  const means = new Array<number>(75).fill(0);
  const fg: number[][] = [[], [], []];
  for (let y = 0; y < 15; y++) for (let x = 0; x < 15; x++) {
    const offset = (y * 15 + x) * 3;
    const pixel = rgb.slice(offset, offset + 3).map(v => v / 255);
    const cell = (Math.floor(y / 3) * 5 + Math.floor(x / 3)) * 3;
    pixel.forEach((v, c) => means[cell + c] += v / 9);
    if (Math.min(...pixel) < .84) pixel.forEach((v, c) => fg[c].push(v));
  }
  if (fg[0].length < 8) return null;
  const avg = fg.map(a => a.reduce((s, v) => s + v, 0) / a.length);
  fg.forEach(a => a.sort((a, b) => a - b));
  const quantiles = [.25, .5, .75].flatMap(q => fg.map(a => {
    const p = q * (a.length - 1), lo = Math.floor(p), hi = Math.ceil(p);
    return a[lo] + (a[hi] - a[lo]) * (p - lo);
  }));
  return [...means, ...avg, ...quantiles, fg[0].length / 225];
}

export function classifyGrade(features: number[] | null) {
  if (!features || features.length !== model.weights[0].length) return null;
  const scores = model.weights.map((w, i) => w.reduce((sum, v, j) => sum + v * features[j], model.bias[i]));
  const max = Math.max(...scores), best = scores.indexOf(max);
  const confidence = 1 / scores.reduce((sum, v) => sum + Math.exp(v - max), 0);
  const distance = Math.sqrt(model.centroids[best].reduce((sum, v, i) => sum + (v - features[i]) ** 2, 0) / features.length);
  // Softmax alone is not an out-of-distribution detector.
  if (confidence < model.threshold || distance > model.maxDistance) return null;
  return model.classes[best];
}

export function sampleGrade(image: ImageData, bounds: Bounds, x: number, y: number) {
  const rgb: number[] = [];
  for (let i = 0; i < 15; i++) for (let j = 0; j < 15; j++) {
    const px = Math.floor(bounds.left + bounds.width * (x - .018 + .036 * (j + .5) / 15));
    const py = Math.floor(bounds.bottom + bounds.width * (y - .021 + .042 * (i + .5) / 15));
    if (px < 0 || py < 0 || px >= image.width || py >= image.height) return null;
    const index = (py * image.width + px) * 4;
    rgb.push(image.data[index], image.data[index+1], image.data[index+2]);
  }
  return classifyGrade(gradeFeatures(rgb));
}

/** Fallback for screenshots with modest letterboxing or extra margins.
 * Require the same relative band geometry and independent grade evidence
 * before using the looser bounds for other OCR crops. */
export function locatePaddedStatHeader(image: ImageData): Bounds | null {
  const {data, width: w, height: h} = image;
  const green = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    return g > 130 && g > r + 25 && g > b + 60;
  };
  const runs: {top: number; bottom: number}[] = [];
  let top = -1;
  for (let y = Math.floor(h * .12); y < h * .65; y++) {
    let count = 0;
    for (let x = 0; x < w; x += 4) if (green(x, y)) count++;
    if (count * 4 >= w * .42) {
      if (top < 0) top = y;
    } else if (top >= 0) {
      runs.push({top, bottom: y});
      top = -1;
    }
  }
  if (top >= 0) runs.push({top, bottom: Math.ceil(h * .65)});
  for (const run of runs) {
    const mid = Math.floor((run.top + run.bottom) / 2);
    let left = w, right = 0;
    for (let x = 0; x < w; x++) if (green(x, mid)) {
      left = Math.min(left, x); right = Math.max(right, x);
    }
    const width = right - left, bandHeight = run.bottom - run.top;
    if (width < w * .52 || bandHeight < width * .018 || bandHeight > width * .065 || run.bottom + width * .265 >= h) continue;
    const bounds = {left, width, ...run};
    // Unlike the strict detector, this fallback needs extra positive evidence.
    // Unrelated saturated green bars cannot by themselves establish a header.
    if (centers.filter(([x, y]) => sampleGrade(image, bounds, x, y) !== null).length >= 6) return bounds;
  }
  return null;
}

/** A green band alone is insufficient to establish the details layout. */
export function credibleDetailsHeader(text: string) {
  const stats = screenshotStats.filter(k => new RegExp("\\b" + k + "\\b", "i").test(text)).length;
  const sections = ["track", "distance", "style"].filter(k => new RegExp("\\b" + k + "\\b", "i").test(text)).length;
  return (stats >= 2 && sections >= 2 && /umamusume/i.test(text)) || (stats >= 3 && sections >= 2);
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function editDistance(a: string, b: string) {
  let prev = Array.from({length: b.length + 1}, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row.push(Math.min(prev[j] + 1, row[j-1] + 1, prev[j-1] + (a[i-1] === b[j-1] ? 0 : 1)));
    prev = row;
  }
  return prev[b.length];
}

/** Match only a unique card when both title lines independently match;
 * permit at most one edit per long line, or two on a very long line. */
export function matchCroppedCard(text: string) {
  const exact = matchScreenshotCard(text);
  if (exact) return exact;
  const lines = text.split(/\r?\n/).map(normalize).filter(Boolean);
  if (lines.length !== 2) return null;
  const distance = (a: string, b: string) => {
    const n = normalize(b), d = editDistance(a, n);
    return d <= (n.length >= 16 ? 2 : n.length >= 7 ? 1 : 0) ? d : Infinity;
  };
  const candidates = characterTemplates.map(card => ({card, score: distance(lines[0], card.outfitTitle) + distance(lines[1], card.name)}))
    .filter(c => Number.isFinite(c.score)).sort((a, b) => a.score - b.score);
  if (candidates.length !== 1) return null;
  const {card} = candidates[0];
  return {character: card.name, variant: card.variant ?? card.outfitTitle};
}

/** Alternate digit view for compressed screenshots. Expand the crop slightly,
 * preserve antialiased brown ink, and add a neutral border so Tesseract does not
 * mistake a tightly clipped numeral for a shorter stat. */
function alternateStatCrop(source: HTMLCanvasElement, bounds: Bounds, index: number) {
  const cell = bounds.width / 5;
  const x = bounds.left + cell * (index + .37), y = bounds.bottom + bounds.width * .006;
  const w = cell * .61, h = bounds.width * .067;
  const crop = document.createElement("canvas");
  crop.width = Math.round(w * 4); crop.height = Math.round(h * 4);
  const ctx = crop.getContext("2d")!;
  ctx.drawImage(source, x, y, w, h, 0, 0, crop.width, crop.height);
  const pixels = ctx.getImageData(0, 0, crop.width, crop.height);
  let left = crop.width, top = crop.height, right = -1, bottom = -1;
  for (let j = 0; j < pixels.data.length; j += 4) {
    const [r, g, b] = [pixels.data[j], pixels.data[j+1], pixels.data[j+2]];
    const ink = r < 220 && g < 170 && b < 155 && r > b + 10 && r > g + 10;
    const color = ink ? 0 : 255;
    pixels.data[j] = pixels.data[j+1] = pixels.data[j+2] = color;
    pixels.data[j+3] = 255;
    if (ink) {
      const px = (j / 4) % crop.width, py = Math.floor(j / 4 / crop.width);
      left = Math.min(left, px); right = Math.max(right, px);
      top = Math.min(top, py); bottom = Math.max(bottom, py);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  if (right < left || bottom < top) return crop;
  const bordered = document.createElement("canvas");
  bordered.width = right - left + 25; bordered.height = bottom - top + 25;
  const target = bordered.getContext("2d")!;
  target.fillStyle = "#fff"; target.fillRect(0, 0, bordered.width, bordered.height);
  target.drawImage(crop, left, top, right - left + 1, bottom - top + 1, 12, 12, right - left + 1, bottom - top + 1);
  return bordered;
}
type DigitRead = {text: string; confidence: number};
/** Require two independently preprocessed views to agree. An OCR score is
 * not proof of accuracy, so never select a winner on conflicting numerals. */
export function reconcileStatReads(first: DigitRead, second: DigitRead) {
  const a = first.text.trim(), b = second.text.trim();
  const valid = (v: string) => /^\d{1,4}$/.test(v) && +v > 0 && +v <= 2000;
  if (!valid(a) || !valid(b) || a !== b || Math.max(first.confidence, second.confidence) < 70) return null;
  return a;
}

/** When localized digit recognition ran, it supersedes sparse-page OCR even
 * if it abstained. Otherwise preserve a separately parsed raw candidate. */
export function resolveStatCandidate(raw: string, localized: string | null, localizedStats: boolean) {
  return localizedStats ? localized ?? "" : raw;
}
export async function recognizeHeader(canvas: HTMLCanvasElement, worker: Worker, signal: AbortSignal,
  onProgress: (msg: string) => void, rawText: string): Promise<{
  statCandidates: (string | null)[]; cardText: string; character?: string; variant?: string;
  aptitudeCandidates: Partial<Record<Aptitude, string>>; warnings: string[]; localizedStats: boolean; bounds: Bounds | null;
}> {
  const result = {
    statCandidates: Array<string | null>(5).fill(null), cardText: "", aptitudeCandidates: {} as Partial<Record<Aptitude, string>>,
    warnings: [] as string[], localizedStats: false, bounds: null as Bounds | null, character: undefined as string | undefined, variant: undefined as string | undefined,
  };
  signal.throwIfAborted();
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || !credibleDetailsHeader(rawText)) return result;
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const bounds = locateStatHeader(pixels) ?? locatePaddedStatHeader(pixels);
  if (!bounds) return result;
  result.localizedStats = true;
  result.bounds = bounds;
  onProgress("Reading aptitude grades");
  for (const [i, [x, y]] of centers.entries()) {
    const grade = sampleGrade(pixels, bounds, x, y);
    if (grade) result.aptitudeCandidates[screenshotAptitudes[i]] = grade;
  }
  const unread = screenshotAptitudes.filter(k => !result.aptitudeCandidates[k]);
  if (unread.length) result.warnings.push("Review unread aptitude grades: " + unread.join(", "));
  try {
    const card = characterCrop(canvas, bounds);
    if (card) {
      onProgress("Reading character and outfit");
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, tessedit_char_whitelist: "" });
      const recognized = await worker.recognize(card);
      signal.throwIfAborted();
      if (recognized.data.confidence >= 65) {
        result.cardText = recognized.data.text;
        const match = matchCroppedCard(result.cardText);
        if (match) Object.assign(result, match);
      }
    }
    if (!result.character) {
      const match = matchScreenshotCard(rawText);
      if (match) Object.assign(result, match);
    }
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: "0123456789" });
    for (const [index, crop] of statNumberCrops(canvas, bounds).entries()) {
      signal.throwIfAborted();
      onProgress(`Reading stat ${index + 1} of 5`);
      const recognized = await worker.recognize(crop);
      signal.throwIfAborted();
      const alternate = await worker.recognize(alternateStatCrop(canvas, bounds, index));
      signal.throwIfAborted();
      const value = reconcileStatReads(recognized.data, alternate.data);
      result.statCandidates[index] = value;
      if (!value) result.warnings.push(`Review unread or conflicting ${screenshotStats[index]} digits.`);
    }
  } finally {
    if (!signal.aborted) await worker.setParameters({ tessedit_char_whitelist: "", tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  }
  return result;
}
