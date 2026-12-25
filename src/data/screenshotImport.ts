import { characterTemplates } from "./characters";
import { globalSkillOptions, unmodeledSourceSkillOptions, inheritedUniqueSkillOptions } from "./skills";
import { skills as modeledSkills } from "./fixtures";
/** Conservative text heuristics for English Global screenshots. Never infer
 * numbers from unrelated text, and discard conflicting candidates. */
export const screenshotStats = ["speed", "stamina", "power", "guts", "wit"] as const;
export const screenshotAptitudes = ["turf", "dirt", "sprint", "mile", "medium", "long", "front", "pace", "late", "end"] as const;
type Stat = typeof screenshotStats[number];
type Aptitude = typeof screenshotAptitudes[number];
export type ScreenshotDraft = {
  stats: Record<Stat, string>;
  aptitudes: Record<Aptitude, string>;
  character: string;
  variant: string;
  buildName: string;
  strategy: string;
  uniqueSkillLevel: string;
  skills: string;
};

export function emptyScreenshotDraft(): ScreenshotDraft {
  return {
    stats: Object.fromEntries(screenshotStats.map(key => [key, ""])) as ScreenshotDraft["stats"],
    aptitudes: Object.fromEntries(screenshotAptitudes.map(key => [key, ""])) as ScreenshotDraft["aptitudes"],
    character: "", variant: "", buildName: "", strategy: "", uniqueSkillLevel: "", skills: "",
  };
}
const validStat = (value: string) => /^\d{1,4}$/.test(value) && +value >= 1 && +value <= 2000;
const labels = /\b(speed|stamina|power|guts|wit)\b/gi;
const rowLabels = /^speed\s+stamina\s+power\s+guts\s+wit$/i;
const aptitudeLabels: Record<Aptitude, string> = {
  turf: "turf", dirt: "dirt", sprint: "sprint", mile: "mile", medium: "medium", long: "long",
  front: "front(?: runner)?", pace: "pace(?: chaser)?", late: "late(?: surger)?", end: "end(?: closer)?",
};
const isRank = (value: string) => /^[GFEDCBAS]$/.test(value);

/** Recognize the English details-screen structure even when OCR garbles the
 * title. Require independently recognized stat and aptitude-section labels. */
export function resemblesDetailsScreenshot(text: string): boolean {
  return /\bumamusume\b/i.test(text)
    && screenshotStats.filter(key => new RegExp("\\b" + key + "\\b", "i").test(text)).length >= 3
    && ["track", "distance", "style"].every(label => new RegExp("\\b" + label + "\\b", "i").test(text));
}

export function parseScreenshotText(text: string): ScreenshotDraft {
  const draft = emptyScreenshotDraft();
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const candidates = Object.fromEntries(screenshotStats.map(key => [key, new Set<string>()])) as Record<Stat, Set<string>>;
  for (const [i, line] of lines.entries()) {
    // Explicit label/value pairs (possibly with a grade).
    const matches = [...line.matchAll(labels)];
    for (const [j, match] of matches.entries()) {
      const key = match[1].toLowerCase() as Stat;
      const segment = line.slice((match.index ?? 0) + match[0].length, matches[j+1]?.index ?? line.length);
      const found = segment.match(/^\s*[:=]?\s*(?:[GFEDCBAS]\d?\s+)?(\d{1,4})\s*$/i);
      if (found && validStat(found[1])) candidates[key].add(found[1]);
      if (matches.length === 1 && !segment.trim()) {
        const next = lines[i+1]?.match(/^(?:[GFEDCBAS]\d?\s+)?(\d{1,4})$/i);
        if (next && validStat(next[1])) candidates[key].add(next[1]);
      }
    }
    // Column headers followed by an exact five-number row, optionally after grades.
    if (rowLabels.test(line)) {
      const next = lines[i+1] ?? "";
      const numbers = (/^(?:[GFEDCBAS]\d?\s+){4}[GFEDCBAS]\d?$/i.test(next) ? lines[i+2] ?? "" : next).split(/\s+/);
      if (numbers.length === 5 && numbers.every(validStat)) screenshotStats.forEach((key, j) => candidates[key].add(numbers[j]));
    }
  }
  for (const key of screenshotStats) if (candidates[key].size === 1) draft.stats[key] = [...candidates[key]][0];
  for (const key of screenshotAptitudes) {
    const expression = new RegExp("\\b" + aptitudeLabels[key] + "\\s*[:=]?\\s+([GFEDCBAS])\\b", "gi");
    const values = new Set([...text.matchAll(expression)].map(match => match[1].toUpperCase()));
    if (resemblesDetailsScreenshot(text)) {
      // Some details-screen OCR drops the space before a rank (e.g. MediumS).
      // The rank must remain uppercase so ordinary plurals are not mistaken for S.
      const label = aptitudeLabels[key];
      const titleLabel = label[0].toUpperCase() + label.slice(1);
      const joined = new RegExp("\\b(?:" + label + "|" + titleLabel + ")([GFEDCBAS])\\b", "g");
      for (const match of text.matchAll(joined)) values.add(match[1]);
    }
    if (values.size === 1) draft.aptitudes[key] = [...values][0];
  }
  const labeled = (label: string) => {
    const matches = [...new Set(lines.flatMap(line => {
      const match = line.match(new RegExp("^" + label + "\\s*[:=]\\s*(.+)$", "i"));
      return match ? [match[1].trim()] : [];
    }))];
    return matches.length === 1 ? matches[0] : "";
  };
  draft.character = labeled("character(?: name)?");
  draft.variant = labeled("(?:outfit|variant)");
  draft.uniqueSkillLevel = labeled("unique skill level");
  if (!/^[1-6]$/.test(draft.uniqueSkillLevel)) draft.uniqueSkillLevel = "";
  // Only explicitly labeled skill names; no fuzzy skill guessing.
  draft.skills = lines.flatMap(line => {
    const match = line.match(/^skill\s*:\s*(.+)$/i);
    return match ? [match[1].trim()] : [];
  }).join("\n");
  // Match real skill names literally, including adjacent wrapped lines. Do
  // not normalize OCR lookalike symbols for circle/Double-circle ranks.
  if (resemblesDetailsScreenshot(text)) {
    const exactSkillNames = new Set([...globalSkillOptions, ...unmodeledSourceSkillOptions].map(skill => skill.name));
    const ownerUniques = new Set(characterTemplates.map(card => card.uniqueSkillName));
    const possible = new Set<string>();
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index].replace(/^[©®•]\s+/, "");
      for (const candidate of [line, `${line} ${lines[index + 1] ?? ""}`.trim()]) {
        if (exactSkillNames.has(candidate) && !ownerUniques.has(candidate)) possible.add(candidate);
      }
    }
    draft.skills = [...new Set([...(draft.skills ? draft.skills.split("\n") : []), ...possible])].join("\n");
    const level = [...new Set(lines.flatMap(line => line.match(/^Lvl?\s*([1-6])$/i)?.[1] ?? []))];
    if (level.length === 1) draft.uniqueSkillLevel ||= level[0];
  }
  return draft;
}

export function matchScreenshotCard(text: string) {
  const normalized = (value: string) => value.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9']/g, "");
  const searchable = normalized(text);
  const matches = characterTemplates.filter(card =>
    normalized(card.name) && normalized(card.outfitTitle) &&
    searchable.includes(normalized(card.name)) && searchable.includes(normalized(card.outfitTitle)));
  return matches.length === 1 ? { character: matches[0].name, variant: matches[0].variant ?? matches[0].outfitTitle } : null;
}

export function screenshotDraftMissing(draft: ScreenshotDraft): string[] {
  return [
    ...(!draft.character.trim() ? ["Character"] : []),
    ...(!draft.variant.trim() && characterTemplates.filter(card => card.name.toLowerCase() === draft.character.trim().toLowerCase()).length > 1 ? ["Outfit / variant"] : []),
    ...(!draft.buildName.trim() ? ["Build name"] : []),
    ...screenshotStats.filter(key => !validStat(draft.stats[key])),
    ...screenshotAptitudes.filter(key => !isRank(draft.aptitudes[key])),
    ...(!["front", "pace", "late", "end"].includes(draft.strategy) ? ["Strategy"] : []),
    ...(!/^[1-6]$/.test(draft.uniqueSkillLevel) ? ["Unique skill level"] : []),
  ];
}

export function screenshotDraftJson(draft: ScreenshotDraft): string {
  if (screenshotDraftMissing(draft).length) throw new Error("Complete all required screenshot fields.");
  // Screenshot review uses exact catalog names. In particular, an unknown
  // scenario skill must never be mapped to a shorter, unrelated fuzzy alias.
  const normalized = (name: string) => name.normalize("NFC").trim().toLocaleLowerCase();
  const catalogNames = new Map([...globalSkillOptions, ...inheritedUniqueSkillOptions,
    ...unmodeledSourceSkillOptions, ...modeledSkills].map(skill => [normalized(skill.name), skill.name]));
  const reviewedNames = [...new Set(draft.skills.split(/\r?\n/).map(skill => skill.trim()).filter(Boolean))];
  const skills: string[] = [], unmappedSkillNames: string[] = [];
  for (const name of reviewedNames) {
    const exact = catalogNames.get(normalized(name));
    if (exact) skills.push(exact);
    else unmappedSkillNames.push(name);
  }
  return JSON.stringify({
    character: draft.character.trim(), ...(draft.variant.trim() ? { variant: draft.variant.trim() } : {}),
    buildName: draft.buildName.trim(),
    stats: Object.fromEntries(screenshotStats.map(key => [key, Number(draft.stats[key])])),
    aptitudes: {
      surface: { turf: draft.aptitudes.turf, dirt: draft.aptitudes.dirt },
      distance: { sprint: draft.aptitudes.sprint, mile: draft.aptitudes.mile, medium: draft.aptitudes.medium, long: draft.aptitudes.long },
      strategy: { front: draft.aptitudes.front, pace: draft.aptitudes.pace, late: draft.aptitudes.late, end: draft.aptitudes.end },
    },
    strategy: draft.strategy, uniqueSkillLevel: Number(draft.uniqueSkillLevel),
    skills: [...new Set(skills)],
    ...(unmappedSkillNames.length ? { unmappedSkillNames } : {}),
  }, null, 2);
}

/** Present exact base-name rank alternatives to the reviewer, never choose
 * between them from garbled OCR. Unknown names get no invented suggestions. */
export function screenshotRankChoices(raw: string): string[] {
  const normalize = (value: string) => value.normalize("NFC").toLocaleLowerCase().replace(/\s+/g," ").trim();
  const plain = raw.trim().replace(/\s+[○◎◯©®0OCo°_=Tt()|]+$/i,"").trim();
  const target = normalize(plain);
  if (!target) return [];
  return [...new Set([...globalSkillOptions, ...unmodeledSourceSkillOptions].map(skill => skill.name)
    .filter(name => /[○◎]$/.test(name) && normalize(name.slice(0,-1))===target))];
}

/** Same-build screenshots may show different skill scroll positions. Existing
 * user-entered fields win, and conflicting observations are surfaced. */
export function mergeScreenshotDraft(current: ScreenshotDraft, incoming: ScreenshotDraft) {
  const merged: ScreenshotDraft = { ...current, stats: { ...current.stats }, aptitudes: { ...current.aptitudes } };
  const conflicts: string[] = [];
  function mergeValue(key: string, prior: string, next: string) {
    if (prior && next && prior.trim().toLowerCase() !== next.trim().toLowerCase()) conflicts.push(key);
    return prior || next;
  }
  for (const key of screenshotStats) merged.stats[key] = mergeValue(key, current.stats[key], incoming.stats[key]);
  for (const key of screenshotAptitudes) merged.aptitudes[key] = mergeValue(`${key} aptitude`, current.aptitudes[key], incoming.aptitudes[key]);
  for (const key of ["character", "variant", "buildName", "strategy", "uniqueSkillLevel"] as const) {
    merged[key] = mergeValue(key, current[key], incoming[key]);
  }
  if (!conflicts.length) merged.skills = [...new Set((current.skills + "\n" + incoming.skills).split(/\r?\n/).map(x => x.trim()).filter(Boolean))].join("\n");
  // Conflicting stats/card may indicate a different Uma. Do not blend builds.
  return { draft: conflicts.length ? current : merged, conflicts };
}
