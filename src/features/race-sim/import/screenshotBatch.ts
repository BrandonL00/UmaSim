import { emptyScreenshotDraft, mergeScreenshotDraft, screenshotStats, screenshotAptitudes, type ScreenshotDraft } from "../../../data/screenshotImport";

export type BatchHeader = { draft: ScreenshotDraft; text: string; confidence: number | null; warnings: string[] };

/** A skill-only fragment cannot silently join a different runner. Compare the
 * repeated card/header across screenshots, abstaining if identity is weak. */
export function compareScreenshotBuilds(current: ScreenshotDraft, next: ScreenshotDraft) {
  const issues: string[] = [];
  const norm = (s: string) => s.trim().toLocaleLowerCase();
  for (const key of ["character", "variant"] as const) {
    if (current[key] && next[key] && norm(current[key]) !== norm(next[key])) issues.push(key);
  }
  let matchingStats = 0;
  for (const key of screenshotStats) {
    if (current.stats[key] && next.stats[key]) {
      if (current.stats[key] === next.stats[key]) matchingStats++;
      else issues.push(key);
    }
  }
  for (const key of screenshotAptitudes) {
    if (current.aptitudes[key] && next.aptitudes[key] && current.aptitudes[key] !== next.aptitudes[key]) issues.push(`${key} aptitude`);
  }
  const sameCard = Boolean(current.character && next.character && current.variant && next.variant &&
    norm(current.character) === norm(next.character) && norm(current.variant) === norm(next.variant));
  return { issues, matchingStats, sameCard, verified: issues.length === 0 && (matchingStats >= 3 || (sameCard && matchingStats >= 2)) };
}

/** Preserve screenshot selection order unless a later image supplies the
 * first identifiable header, then merge only verified same-build screens. */
export function mergeBatchHeaders(headers: BatchHeader[]) {
  const warnings = headers.flatMap((header, index) => header.warnings.map(warning => `Image ${index + 1}: ${warning}`));
  const quality = (header: BatchHeader) =>
    screenshotStats.filter(key => header.draft.stats[key]).length + (header.draft.character && header.draft.variant ? 2 : 0);
  const ranked = headers.map((header, index) => ({ header, index })).sort((a,b) => quality(b.header) - quality(a.header));
  if (!ranked.length) return { draft: emptyScreenshotDraft(), accepted: [] as number[], warnings };
  let draft = ranked[0].header.draft;
  const accepted = [ranked[0].index];
  for (const { header, index } of ranked.slice(1)) {
    const match = compareScreenshotBuilds(draft, header.draft);
    if (!match.verified) {
      warnings.push(match.issues.length
        ? `Image ${index + 1} not combined: different ${match.issues.join(", ")}. Upload only the same Uma build.`
        : `Image ${index + 1} not combined: not enough matching card/stats to confirm the same build.`);
      continue;
    }
    const merged = mergeScreenshotDraft(draft, header.draft);
    if (merged.conflicts.length) {
      warnings.push(`Image ${index + 1} not combined: conflicting ${merged.conflicts.join(", ")}.`);
      continue;
    }
    draft = merged.draft;
    accepted.push(index);
  }
  return { draft, accepted: accepted.sort((a,b) => a-b), warnings };
}

export function uniqueSkillNames(values: readonly string[]): string[] {
  const seen = new Set<string>();
  return values.map(s=>s.trim()).filter(s=>{
    const key=s.toLocaleLowerCase();
    if (!s || seen.has(key)) return false;
    seen.add(key);return true;
  });
}
