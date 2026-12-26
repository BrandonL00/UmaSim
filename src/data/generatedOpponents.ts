import { characterTemplates, type CharacterTemplate } from "./characters";
import { createGlobalSkillEngineMap, globalSkillOptions, unmodeledSourceSkillOptions, type GlobalSkill, type GlobalSkillConditionGroup } from "./skills";
import { defaultRaceEngine } from "../domain/race/engineRegistry";
import { createSeededRandom } from "../domain/race/engines/v3/random";
import type { GroundCondition, RaceSeason, Track, Weather } from "../domain/race/engines/v3/types";
import type { AptitudeRank, RunnerBuild, StatBlock, StatKey, Strategy } from "../domain/uma/types";
import { resolveActiveSkillIds } from "../domain/skills/selection";
import { getCMOpponentProfile, profileStats, type CMProfile, type ProfileRole } from "./opponentProfiles";

export type OpponentStrength = "standard" | "strong" | "matched" | "cm-profile";

export const opponentStrengthOptions: ReadonlyArray<{ value: OpponentStrength; label: string; description: string }> = [
  { value: "standard", label: "Standard", description: "Varied, course-fit builds with fixed training targets." },
  { value: "strong", label: "Strong", description: "Higher stat and skill targets for tougher tests." },
  { value: "matched", label: "Matched", description: "Match the simulated pace of your selected builds." },
  { value: "cm-profile", label: "CM profile", description: "Course-specific competitive builds and debuffers; not ranked matchmaking." },
];

export type GenerateOpponentsOptions = {
  track: Track;
  count: number;
  seed: string;
  strength?: OpponentStrength;
  /** Existing entries to avoid duplicating and, only in Matched, use as a stat reference. */
  selectedRunners?: readonly RunnerBuild[];
  groundCondition?: GroundCondition;
  season?: RaceSeason;
  weather?: Weather;
  /** Global CM identifier, used only by the explicit profile mode. */
  cmEventId?: number;
};

const strengths = new Set(opponentStrengthOptions.map(option => option.value));
const strategies: Strategy[] = ["front", "pace", "late", "end"];
const statKeys: StatKey[] = ["speed", "stamina", "power", "guts", "wit"];
const ranks: AptitudeRank[] = ["G", "F", "E", "D", "C", "B", "A", "S"];
export const opponentStatCaps: StatBlock = { speed: 1500, stamina: 1400, power: 1500, guts: 1300, wit: 1300 };
const skillById = createGlobalSkillEngineMap();
const optionsById = new Map([...globalSkillOptions,...unmodeledSourceSkillOptions].map(option => [option.id, option]));

const ownerUniqueIds = new Set(characterTemplates.flatMap(card => card.uniqueSkillCandidateIds));
const modeledUniques = new Set([...ownerUniqueIds].filter(id => {
  const skill = skillById.get(id);
  return !!skill && defaultRaceEngine.canModelGlobalSkill(skill);
}));
const inheritedIds = new Set(characterTemplates.flatMap(card => card.inheritedUniqueSkillId ? [card.inheritedUniqueSkillId] : []));
const generatedPrefix = "generated-opponent-";

/** Old random fillers are transient opponents too (e.g. when loaded from run history). */
export function isGeneratedOpponent(runner: Pick<RunnerBuild, "id">): boolean {
  return runner.id.startsWith(generatedPrefix) || runner.id.startsWith("field-filler-");
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function median(numbers: number[]): number {
  const ordered = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return (ordered[mid] + ordered[Math.floor((ordered.length - 1) / 2)]) / 2;
}

function weightedPick<T>(values: readonly T[], weight: (value: T) => number, random: () => number): T {
  if (values.length === 0) throw new Error("No eligible opponent candidate");
  const weights = values.map(value => Math.max(0, weight(value)));
  let draw = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < values.length; i++) {
    draw -= weights[i];
    if (draw < 0) return values[i];
  }
  return values[values.length - 1];
}

/** Transparent Grand Masters-era training targets. Not an observed lobby distribution.
 *  At 2,000 m the standard reference is 1400 / 820 / 1150 / 800 / 1050.
 *  Shift training investment toward stamina at longer distances, rather than copying
 *  an opponent's current stats to an unsuitable distance or balancing to win rates.
 */
export function opponentStatTarget(track: Track, strength: "standard" | "strong" = "standard"): StatBlock {
  const distance = track.distanceMeters;
  const strong = strength === "strong";
  return {
    speed: strong ? 1480 : 1400,
    stamina: Math.round(clamp(420 + (distance - 1200) * .50 + (strong ? 50 : 0), 350, 1340)),
    power: Math.round(clamp((strong ? 1260 : 1150) + (2000 - distance) * .10, 1030, 1420)),
    guts: Math.round(clamp((strong ? 1000 : 800) + (2000 - distance) * .075, 640, 1120)),
    wit: strong ? 1200 : 1050,
  };
}

export function matchedReferenceRunners(track: Track, selected: readonly RunnerBuild[]) {
  return selected.filter(runner => !isGeneratedOpponent(runner)
    // A course-mismatched build is not a useful power reference for the new field.
    && ranks.indexOf(runner.aptitudes.surface[track.surface]) >= 4
    && ranks.indexOf(runner.aptitudes.distance[track.distanceCategory]) >= 4
    && statKeys.every(key => Number.isFinite(runner.stats[key]) && runner.stats[key] > 0));
}

function userReference(track: Track, selected: readonly RunnerBuild[]) {
  const eligible = matchedReferenceRunners(track, selected);
  if (!eligible.length) return { scale: 1, skillTarget: undefined, stats: undefined };
  const total = (stats: StatBlock) => statKeys.reduce((sum, key) => sum + stats[key], 0);
  const scale = clamp(median(eligible.map(runner => total(runner.stats))) / total(opponentStatTarget(track)), .25, 1.25);
  const skillTarget = clamp(Math.round(median(eligible.map(runner => activeIds(runner.skillIds).length))), 0, 20);
  const stats = Object.fromEntries(statKeys.map(key => [key, median(eligible.map(runner => runner.stats[key]))])) as StatBlock;
  return { scale, skillTarget, stats };
}

function statsFor(track: Track, strength: OpponentStrength, strategy: Strategy, scale: number, random: () => number, referenceStats?: StatBlock): StatBlock {
  const target = opponentStatTarget(track, strength === "strong" ? "strong" : "standard");
  const quality = (random() - .5) * (strength === "strong" ? .09 : .14);
  // Imperfect training trade-offs: more guts/power isn't free. A common quality draw
  // keeps overall build strength correlated; small opposing noise varies stat shapes.
  const powerGuts = (random() - .5) * 180;
  const witGuts = (random() - .5) * 140;
  const staminaSpeed = (random() - .5) * 130;
  const adjustments: StatBlock = {
    speed: -staminaSpeed * .55,
    stamina: staminaSpeed + (strategy === "pace" ? 55 : strategy === "front" ? 30 : 0),
    power: powerGuts + (track.surface === "dirt" ? 35 : 0),
    guts: -powerGuts * .6 + witGuts * .75,
    wit: -witGuts + (strategy === "front" ? 45 : 0),
  };
  return Object.fromEntries(statKeys.map(key => {
    // Retain course-appropriate stamina, even for weaker matched training.
    const factor = key === "stamina" ? Math.max(referenceStats ? .45 : .80, scale) : scale;
    const minimum = referenceStats ? (key === "stamina" ? 200 : 120) : key === "stamina" ? Math.min(350, target.stamina) : 350;
    const jitter = (random() - .5) * (key === "speed" ? 100 : 140);
    const center = referenceStats ? .65 * referenceStats[key] + .35 * target[key] * factor : target[key] * factor;
    return [key, Math.round(clamp(center * (1 + quality) + adjustments[key] + jitter, minimum, opponentStatCaps[key]))];
  })) as StatBlock;
}

type CardChoice = { card: CharacterTemplate; strategy: Strategy; inheritanceCost: number };
function candidateCards(track: Track): CardChoice[] {
  const choices = characterTemplates
    .flatMap(card => strategies.map(strategy => {
      const baseRanks = [
        ranks.indexOf(card.aptitudes.surface[track.surface]),
        ranks.indexOf(card.aptitudes.distance[track.distanceCategory]),
        ranks.indexOf(card.aptitudes.strategy[strategy]),
      ];
      return { card, strategy, inheritanceCost: baseRanks.reduce((sum, rank) => sum + Math.max(0, 6 - rank), 0), minRank: Math.min(...baseRanks) };
    }));
  // Native A is preferred. Modest inheritance upgrades (e.g. B dirt) are viable.
  // Keep a broader fallback if future courses have very few released compatible cards;
  // never fill the race with a G aptitude runner merely because it is in the catalog.
  for (const maxCost of [3, 4, 5]) {
    const eligible = choices.filter(choice => choice.inheritanceCost <= maxCost && choice.minRank >= 3);
    if (eligible.length) return eligible;
  }
  return [];
}

function strategyPrior(track: Track, strategy: Strategy): number {
  const weights = {
    sprint: { front: 4, pace: 4, late: 3, end: 1.5 },
    mile: { front: 4, pace: 4, late: 3, end: 2 },
    medium: { front: 4, pace: 4, late: 3, end: 2.5 },
    long: { front: 3, pace: 3, late: 3, end: 4 },
  };
  return weights[track.distanceCategory][strategy];
}

type SkillCategory = "speed" | "accel" | "heal" | "green" | "start" | "debuff";
type SkillCandidate = { id: string; skill: GlobalSkill; groups: GlobalSkillConditionGroup[]; categories: Set<SkillCategory>; preferred: boolean; inherited: boolean };
const distanceCode = { sprint: 1, mile: 2, medium: 3, long: 4 };
const strategyCode = { front: 1, pace: 2, late: 3, end: 4 };
const seasonCode = { spring: 1, summer: 2, fall: 3, winter: 4, cherryBlossom: 5 };
const weatherCode = { sunny: 1, cloudy: 2, rainy: 3, snowy: 4 };
const groundCode = { firm: 1, good: 2, soft: 3, heavy: 4 };

function compare(actual: number, op: string, value: number): boolean {
  if (op === "==") return actual === value;
  if (op === "!=") return actual !== value;
  if (op === ">=") return actual >= value;
  if (op === "<=") return actual <= value;
  if (op === ">") return actual > value;
  return actual < value;
}

/** A conservative check of static conditions; no assertion that a dynamic trigger will occur. */
function expressionFits(expression: string | null, options: GenerateOpponentsOptions, strategy: Strategy, debuffer = false): boolean {
  if (!expression) return true;
  const { track, weather, season, groundCondition } = options;
  const fields: Record<string, number | undefined> = {
    always: 1,
    distance_type: distanceCode[track.distanceCategory],
    running_style: strategyCode[strategy],
    ground_type: track.surface === "turf" ? 1 : 2,
    rotation: track.direction === "clockwise" ? 1 : track.direction === "counterclockwise" ? 2 : track.direction === "straight" ? 0 : undefined,
    track_id: track.venueId,
    is_basis_distance: track.distanceMeters % 400 === 0 ? 1 : 0,
    season: season === undefined ? undefined : seasonCode[season],
    weather: weather === undefined ? undefined : weatherCode[weather],
    ground_condition: groundCondition === undefined ? undefined : groundCode[groundCondition],
  };
  return expression.split("@").some(branch => branch.split("&").every(token => {
    const match = token.trim().match(/^([a-z0-9_]+)(==|!=|>=|<=|>|<)(-?\d+(?:\.\d+)?)$/);
    if (!match) return false;
    const [, field, op, raw] = match;
    if (field in fields) {
      const actual = fields[field];
      return actual !== undefined && compare(actual, op, Number(raw));
    }
    if (field === "corner") return track.segments.some(segment => compare(Number(segment.kind === "corner"), op, Number(raw)));
    if (field === "slope") return track.segments.some(segment => compare(segment.slope === "uphill" ? 1 : segment.slope === "downhill" ? 2 : 0, op, Number(raw)));
    if (["all_corner_random", "corner_random", "is_finalcorner", "is_finalcorner_random", "is_finalcorner_laterhalf"].includes(field)
      && !track.segments.some(segment => segment.kind === "corner")) return false;
    if (["straight_random", "last_straight_random", "is_last_straight", "is_last_straight_onetime"].includes(field)
      && !track.segments.some(segment => segment.kind === "straight")) return false;
    if (field === "up_slope_random" && !track.segments.some(segment => segment.slope === "uphill")) return false;
    if (field === "down_slope_random" && !track.segments.some(segment => segment.slope === "downhill")) return false;
    // Avoid setup-dependent skill chains, popularity, debuff tactics and other requirements
    // for which this generator cannot establish a reasonable build prerequisite.
    if (/^(activate_count_|same_skill_horse_count|running_style_equal_|popularity|post_number)/.test(field)) return false;
    if (!debuffer && /^(running_style_count_|temptation_opponent_count_|running_style_temptation_)/.test(field)) return false;
    return true;
  }));
}

function categoryFor(effect: {type: number; value: number}): SkillCategory | undefined {
  if (effect.value <= 0) return undefined;
  if ([22, 27].includes(effect.type)) return "speed";
  if (effect.type === 31) return "accel";
  if (effect.type === 9) return "heal";
  if ([1, 2, 3, 4, 5, 32].includes(effect.type)) return "green";
  if ([10, 14].includes(effect.type)) return "start";
  return undefined;
}

const distanceTags = { sprint: "sho", mile: "mil", medium: "med", long: "lng" };
const strategyTags = { front: "run", pace: "ldr", late: "btw", end: "cha" };
const distanceTagSet = new Set(Object.values(distanceTags));
const styleTagSet = new Set(Object.values(strategyTags));

function skillCandidates(options: GenerateOpponentsOptions, card: CharacterTemplate, strategy: Strategy, profile?: CMProfile, role?: ProfileRole): SkillCandidate[] {
  const owned = new Set([...card.innateSkillIds, ...card.awakeningSkillIds]);
  const result: SkillCandidate[] = [];
  for (const [id, skill] of skillById) {
    if (!skill.availability.globalReleased || /×/.test(skill.name)) continue;
    const debuff = skill.tags.includes("dbf");
    if (debuff && role !== "debuffer") continue;
    if (profile?.scenario === "grand-concert" && skill.sourceIds.scenarioIds.includes(6) && !owned.has(id)) continue;
    const inherited = inheritedIds.has(id);
    if (ownerUniqueIds.has(id) || id === card.inheritedUniqueSkillId) continue;
    if (!inherited && !(skill.rarity === "normal" || (skill.rarity === "rare" && owned.has(id)))) continue;
    // Catalog lacks complete support-card source metadata; normal learnable skills are
    // approximations. Gold skills are conservatively restricted to this outfit's kit.
    if (!inherited && skill.sourceIds.scenarioIds.length && skill.sourceIds.characterIds.length === 0
      && !owned.has(id)) continue;
    if (skill.tags.some(tag => distanceTagSet.has(tag)) && !skill.tags.includes(distanceTags[options.track.distanceCategory])) continue;
    if (skill.tags.some(tag => styleTagSet.has(tag)) && !skill.tags.includes(strategyTags[strategy])) continue;
    if (skill.tags.includes("dir") && options.track.surface !== "dirt") continue;
    const compatibleDebuff = (group: GlobalSkillConditionGroup) => group.effects.some(effect =>
      effect.value < 0 && [8,9,21,31].includes(effect.type) || effect.type === 13 && effect.value > 0);
    const groups = skill.conditionGroups.filter(group =>
      (debuff ? compatibleDebuff(group) :
        group.effects.every(effect => effect.value >= 0 && ![21, 37].includes(effect.type)) &&
        group.effects.some(effect => categoryFor(effect) !== undefined)) &&
      expressionFits(group.condition, options, strategy, debuff) && expressionFits(group.precondition, options, strategy, debuff) &&
      defaultRaceEngine.canModelGlobalSkill({ ...skill, conditionGroups: [group] }));
    if (!groups.length) continue;
    const categories = new Set(groups.flatMap(group => group.effects.map(categoryFor).filter((category): category is SkillCategory => !!category)));
    if (debuff) categories.add("debuff");
    result.push({id, skill, groups, categories, preferred: owned.has(id), inherited});
  }
  return result;
}

function activeIds(ids: string[]): string[] {
  // Resolve using only the selected skills, as the catalog resolver ignores unselected skills.
  return resolveActiveSkillIds(ids, ids.flatMap(id => { const option = optionsById.get(id); return option ? [option] : []; }));
}

function skillRoot(name: string): string { return name.replace(/\s*[○◎×]$/, "").trim().toLowerCase(); }

function prerequisiteClosure(id: string, candidates: Map<string, SkillCandidate>, visited = new Set<string>()): string[] | null {
  if (visited.has(id) || !candidates.has(id)) return null;
  const nextVisited = new Set(visited).add(id);
  const result = new Set<string>();
  for (const required of optionsById.get(id)?.prerequisiteIds ?? []) {
    const closure = prerequisiteClosure(required, candidates, nextVisited);
    if (!closure) return null;
    closure.forEach(candidate => result.add(candidate));
  }
  result.add(id);
  return [...result];
}

function lateAccelTimingWeight(candidate: SkillCandidate, track: Track): number {
  const lateStart = track.distanceMeters * 2 / 3;
  const finalCorners = track.segments.filter(segment => segment.tags?.includes("finalCorner"));
  const finalStraight = track.segments.find(segment => segment.tags?.includes("finalStraight"));
  let best = .6;
  for (const group of candidate.groups) {
    const condition = [group.condition, group.precondition].filter(Boolean).join("&");
    if (/phase_firsthalf_random==2|phase==2|phase>=2|is_lastspurt==1/.test(condition)) best = Math.max(best, 2.4);
    if (/phase_random==2/.test(condition)) best = Math.max(best, 1.4);
    const nearTransition = (onset: number) => onset >= lateStart - 100 && onset <= lateStart + 180 ? 2.8 : .85;
    if (/is_finalcorner(?:_random|_laterhalf)?==1/.test(condition) && finalCorners.length) {
      const start = finalCorners[0].startMeters;
      const end = finalCorners.at(-1)!.endMeters;
      const onset = condition.includes("is_finalcorner_laterhalf") ? (start + end) / 2 : start;
      best = Math.max(best, nearTransition(onset));
    }
    if (/is_last_straight|last_straight_random/.test(condition) && finalStraight) best = Math.max(best, nearTransition(finalStraight.startMeters));
    if (/phase_firsthalf_random==0|phase==0/.test(condition)) best = Math.max(best, 1.2);
  }
  return best;
}

function skillWeight(candidate: SkillCandidate, category: SkillCategory, track: Track): number {
  let weight = candidate.preferred ? 2.5 : 1;
  if (candidate.skill.rarity === "rare") weight *= 1.7;
  if (candidate.skill.tags.includes(distanceTags[track.distanceCategory])) weight *= 1.5;
  if (candidate.groups.some(group => group.condition?.includes("running_style"))) weight *= 1.35;
  // Prefer acceleration near the late-race transition, where most builds can benefit.
  // This is a ranking heuristic rather than a race-engine search for winning combinations.
  if (category === "accel") weight *= lateAccelTimingWeight(candidate, track);
  if (category === "speed" && candidate.groups.some(group => /all_corner_random|straight_random|phase_random==1/.test(group.condition ?? ""))) weight *= 1.5;
  if (category === "heal" && candidate.groups.some(group => !/is_lastspurt|hp_per|phase_random==2|phase_random==3/.test(group.condition ?? ""))) weight *= 1.5;
  if (/◎/.test(candidate.skill.name)) weight *= .7;
  return weight;
}

function selectSkills(options: GenerateOpponentsOptions, card: CharacterTemplate, strategy: Strategy, strength: OpponentStrength, matchSkillTarget: number | undefined, random: () => number, profile?: CMProfile, role?: ProfileRole): string[] {
  const candidates = skillCandidates(options, card, strategy, profile, role);
  const byId = new Map(candidates.map(candidate => [candidate.id, candidate]));
  const selected: string[] = [];
  const paidBudget = profile ? (role === "debuffer" ? 2300 + Math.round(random()*500) : 3100 + Math.round(random()*900)) : strength === "strong" ? 3900 : strength === "matched" && matchSkillTarget !== undefined ? matchSkillTarget * 220 : 3000;
  const activeTarget = profile ? (role === "debuffer" ? 8+Math.floor(random()*4) : profile.skillCount-2+Math.floor(random()*5)) : strength === "strong" ? 17 : strength === "matched" && matchSkillTarget !== undefined ? matchSkillTarget : 13;
  let remaining = paidBudget - (role === "runaway" ? (skillById.get("gt-202051")?.cost ?? 200) : 0);
  const target = activeTarget - Number(role === "runaway");
  const costOf = (id: string) => byId.get(id)?.skill.cost ?? 200;
  const active = () => activeIds(selected);
  function add(category: SkillCategory, inheritance: boolean | null = null, predicate: (candidate: SkillCandidate) => boolean = () => true) {
    const activeCount = active().length;
    const choices = candidates.flatMap(candidate => {
      if (!predicate(candidate) || !candidate.categories.has(category) || selected.includes(candidate.id) || (inheritance !== null && candidate.inherited !== inheritance)) return [];
      if (candidate.inherited && selected.filter(id => inheritedIds.has(id)).length >= 2) return [];
      const closure = prerequisiteClosure(candidate.id, byId);
      if (!closure) return [];
      const added = closure.filter(id => !selected.includes(id));
      const cost = added.reduce((sum, id) => sum + costOf(id), 0);
      if (cost > remaining) return [];
      const nextActive = activeIds([...selected, ...added]);
      if (nextActive.length <= activeCount || nextActive.length > target) return [];
      if (new Set(nextActive.map(id => skillRoot(byId.get(id)?.skill.name ?? ""))).size !== nextActive.length) return [];
      return [{candidate, added, cost}];
    });
    if (!choices.length) return false;
    const chosen = weightedPick(choices, choice => skillWeight(choice.candidate, category, options.track) * (choice.candidate.inherited ? .9 : 1) *
      (category === "debuff" && /Hesitant|Flustered|Subdued|Dominator|All-Seeing Eyes/.test(choice.candidate.skill.name) ? 2 : 1), random);
    selected.push(...chosen.added);
    remaining -= chosen.cost;
    return true;
  }
  if (role === "debuffer") {
    // These are actual released debuffs with compatible source conditions, not
    // a synthetic debuff modifier. Rare skills still require the outfit's kit.
    add("debuff", false, candidate => candidate.preferred && candidate.skill.rarity === "rare");
    const desired = 5+Math.floor(random()*4);
    while(active().length < desired && add("debuff", false)) { /* fill debuffs */ }
    add("green", false, candidate => candidate.groups.some(group => group.effects.some(effect => effect.type === 5)));
    add("heal", false);
    return selected;
  }
  // Festive Miracle (Ashen Miracle Oguri) needs three recovery activations.
  // Reserve actual recovery selections before filling the rest of the budget;
  // a third trigger is not guaranteed, but the build has the required skills.
  const festive = card.uniqueSkillId === "gt-110061";
  if (festive) {
    add("heal", false, candidate => candidate.id === "gt-201571");
    const earlyRecovery = (candidate: SkillCandidate) => candidate.groups.some(group =>
      group.effects.some(effect => effect.type === 9 && effect.value > 0) &&
      /phase(?:_firsthalf_random|_laterhalf_random|_random)?==[01]|corner_random/.test(group.condition ?? ""));
    if (!add("heal", false, earlyRecovery)) add("heal", false);
    if (!add("heal", false, earlyRecovery)) add("heal", false);
  }
  // Inherited unique(s), acceleration, velocity, recovery appropriate to distance,
  // then optional greens. Gold availability is tied to a known obtainable source.
  if (!add("accel", true)) add("speed", true);
  add("accel", false);
  const distance = options.track.distanceCategory;
  if (!festive && (distance === "long" || distance === "medium")) add("heal", false);
  if (!festive && distance === "long") add("heal", false);
  if (strategy === "front") add("start", false);
  if ((strength === "strong" || profile !== undefined) && random() < .75) {
    if (!add("accel", true)) add("speed", true);
  }
  add("speed", false);
  add("green", false);
  if (strength === "strong" || profile !== undefined) add("green", false);
  while (active().length < target) {
    const category = random() < .78 ? "speed" : "accel";
    if (!add(category, false) && !add("speed", false) && !add("accel", false)) break;
  }
  if (role === "runaway") selected.push("gt-202051");
  return selected;
}

function digest(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

export function generateOpponents(options: GenerateOpponentsOptions): RunnerBuild[] {
  const { track, seed, selectedRunners = [] } = options;
  const strength = options.strength && strengths.has(options.strength) ? options.strength : "standard";
  const count = clamp(Math.floor(Number.isFinite(options.count) ? options.count : 0), 0, Math.min(track.laneCount ?? 18, 18));
  if (count === 0) return [];
  if (strength === "cm-profile") return generateProfileOpponents(options, count);
  const choices = candidateCards(track);
  if (choices.length === 0) return [];
  const reference = strength === "matched" ? userReference(track, selectedRunners) : {scale: 1, skillTarget: undefined, stats: undefined};
  const key = [track.id, strength, seed, options.groundCondition, options.season, options.weather].join(":");
  const random = createSeededRandom("opponents-v1:" + key);
  const usedCardIds = new Set(selectedRunners.map(runner => runner.cardId));
  const usedCharacterIds = new Set(selectedRunners.map(runner => runner.characterId));
  const usedIds = new Set(selectedRunners.map(runner => runner.id));
  const styleCounts: Record<Strategy, number> = {front: 0, pace: 0, late: 0, end: 0};
  const result: RunnerBuild[] = [];
  for (let index = 0; index < count; index++) {
    const unused = choices.filter(choice => !usedCardIds.has(choice.card.cardId));
    // Duplicate cards are permitted only when necessary for narrow dirt fields.
    const pool = unused.length ? unused : choices;
    const {card, strategy, inheritanceCost} = weightedPick(pool, choice =>
      strategyPrior(track, choice.strategy) * (1 / (1 + .5 * styleCounts[choice.strategy])) *
      Math.pow(.60, choice.inheritanceCost) * (usedCharacterIds.has(choice.card.characterId) ? .42 : 1) *
      (modeledUniques.has(choice.card.uniqueSkillId) ? 1.12 : 1),
      random);
    usedCardIds.add(card.cardId);
    usedCharacterIds.add(card.characterId);
    styleCounts[strategy]++;
    let id = generatedPrefix + digest(key) + "-" + card.cardId + "-" + (index + 1);
    while (usedIds.has(id)) id += "-x";
    usedIds.add(id);
    const distanceS = inheritanceCost <= 2 && random() < (strength === "strong" ? .76 : .45);
    const aptitudes = {
      surface: {...card.aptitudes.surface, [track.surface]: ranks.indexOf(card.aptitudes.surface[track.surface]) >= 6 ? card.aptitudes.surface[track.surface] : "A" as const},
      distance: {...card.aptitudes.distance, [track.distanceCategory]: distanceS || card.aptitudes.distance[track.distanceCategory] === "S" ? "S" as const : "A" as const},
      strategy: {...card.aptitudes.strategy, [strategy]: ranks.indexOf(card.aptitudes.strategy[strategy]) >= 6 ? card.aptitudes.strategy[strategy] : "A" as const},
    };
    const stats = statsFor(track, strength, strategy, reference.scale, random, reference.stats);
    const skillIds = selectSkills(options, card, strategy, strength, reference.skillTarget, random);
    result.push({
      id,
      name: card.name,
      cardId: card.cardId,
      characterId: card.characterId,
      characterName: card.name,
      outfitTitle: card.outfitTitle,
      variant: card.variant,
      buildName: "Generated opponent",
      stats,
      aptitudes,
      strategy,
      mood: "normal",
      uniqueSkillId: card.uniqueSkillId,
      uniqueSkillLevel: strength === "strong" ? (random() < .65 ? 5 : 4) : (random() < .65 ? 4 : 3),
      skillIds,
    });
  }
  return result;
}

/** Real room outfit counts for a subset of aces are only used within that
 * role/style. The remaining observations retain a generic candidate pool. */
const cm22AceCardCounts: Partial<Record<Strategy, Record<number,number>>> = {
  front: {109801:4511,104601:2587,104602:822},
  pace: {101002:1965,101001:3880,109801:1446,100602:251},
  late: {100601:931,101901:803,109801:199,105202:340},
  end: {101901:5436,100601:1864,105202:1491,101902:329},
};
const cm22AceTotals = {front:11188,pace:14938,late:3948,end:11601};
const cm23Priority: Partial<Record<Strategy,Record<number,number>>> = {
  front:{106802:12,103102:4,102602:4},pace:{100301:8,100602:8},
};
const nativeRunawayCards = new Set([100201,106401,106501,106601]);
const popularDebuffers = new Set([101101,101102,103201,103702,101701,102402,106001,106002]);

function profileCardChoice(
  choices: CardChoice[], profile: CMProfile, role: ProfileRole, strategy: Strategy, random:()=>number
): CardChoice {
  const selectedStyle = choices.filter(choice=>choice.strategy===strategy);
  const pool = selectedStyle.length ? selectedStyle : choices;
  if (role === "runaway") {
    const runaway = pool.filter(choice=>nativeRunawayCards.has(choice.card.cardId));
    if (runaway.length) return weightedPick(runaway, choice=>Math.pow(.60,choice.inheritanceCost),random);
  }
  const ordinaryWeight = (choice:CardChoice) => Math.pow(.60,choice.inheritanceCost)*(modeledUniques.has(choice.card.uniqueSkillId)?1.12:1);
  if (role === "debuffer") return weightedPick(pool,choice=>
    (popularDebuffers.has(choice.card.cardId)?9:1) *
    (ranks.indexOf(choice.card.aptitudes.strategy[strategy])>=5?1.5:.8) *
    (choice.card.awakeningSkillIds.some(id=>skillById.get(id)?.tags.includes("dbf"))?1.6:1),random);
  if (profile.evidence === "room-sample") {
    const known = cm22AceCardCounts[strategy] ?? {};
    const total = cm22AceTotals[strategy];
    const specific = pool.filter(choice=>(known[choice.card.cardId]??0)>0);
    const specificCount = specific.reduce((n,choice)=>n+known[choice.card.cardId],0);
    const ordinary = pool.filter(choice=>!specific.includes(choice));
    if (specific.length && (!ordinary.length || random()<specificCount/total))
      return weightedPick(specific,choice=>known[choice.card.cardId],random);
    if(ordinary.length) return weightedPick(ordinary,ordinaryWeight,random);
  }
  // Only a partial popularity sample exists for Pisces; these weights are
  // guide-informed priors and not population estimates.
  return weightedPick(pool,choice=>ordinaryWeight(choice)*(profile.id === "cm23-guide" ? cm23Priority[strategy]?.[choice.card.cardId]??1 : 1),random);
}

function generateProfileOpponents(options: GenerateOpponentsOptions, count: number): RunnerBuild[] {
  const {track,seed,selectedRunners=[]}=options;
  const profile = getCMOpponentProfile(options);
  const isReleased = (card:CharacterTemplate)=>!profile.releaseCutoff || card.releaseGlobal <= profile.releaseCutoff;
  const aces = candidateCards(track).filter(choice=>isReleased(choice.card));
  if(!aces.length)return [];
  // Dedicated debuffers often have low course aptitude intentionally. Keep
  // natural surface/distance ranks; only require a plausible running style.
  const debuffers:CardChoice[] = characterTemplates.filter(isReleased).flatMap(card=>strategies
    .filter(strategy=>ranks.indexOf(card.aptitudes.strategy[strategy])>=3)
    .map(strategy=>({card,strategy,inheritanceCost:0})));
  const key=[track.id,"cm-profile",profile.id,seed,options.groundCondition,options.season,options.weather].join(":");
  const random=createSeededRandom("cm-opponents-v1:"+key);
  const usedIds=new Set(selectedRunners.map(runner=>runner.id));
  const result:RunnerBuild[]=[];
  for(let index=0;index<count;index++){
    let role:ProfileRole=debuffers.length && random()<profile.debufferRate?"debuffer":"ace";
    const pool=role==="debuffer"?debuffers:aces;
    const availableStyles=strategies.filter(style=>pool.some(choice=>choice.strategy===style));
    const styleWeights=role==="debuffer"?profile.debufferStyle:profile.aceStyle;
    const strategy=weightedPick(availableStyles,style=>styleWeights[style],random);
    if(role==="ace" && strategy==="front" && random()<profile.runawayRate &&
      skillById.get("gt-202051")?.availability.globalReleased && defaultRaceEngine.canModelGlobalSkill(skillById.get("gt-202051")!) &&
      pool.some(choice=>choice.strategy==="front"&&nativeRunawayCards.has(choice.card.cardId)))role="runaway";
    const {card,inheritanceCost}=profileCardChoice(pool,profile,role,strategy,random);
    let id=generatedPrefix+digest(key)+"-"+card.cardId+"-"+(index+1);
    while(usedIds.has(id))id+="-x";
    usedIds.add(id);
    // Character duplication across rival CM teams is legal. Do not exclude
    // opponents merely because the player races the same character/outfit.
    const distanceS=role!=="debuffer" && inheritanceCost<=2 && random()<profile.distanceS;
    const surfaceS=role!=="debuffer" && inheritanceCost<=2 && random()<profile.surfaceS;
    const aptitudes={
      surface:{...card.aptitudes.surface,[track.surface]: role==="debuffer"?card.aptitudes.surface[track.surface]:surfaceS?"S" as const:"A" as const},
      distance:{...card.aptitudes.distance,[track.distanceCategory]:role==="debuffer"?card.aptitudes.distance[track.distanceCategory]:distanceS?"S" as const:"A" as const},
      strategy:{...card.aptitudes.strategy,[strategy]:role==="debuffer"?card.aptitudes.strategy[strategy]:"A" as const},
    };
    const stats=profileStats(profile,role,strategy,random);
    const skillIds=selectSkills(options,card,strategy,"cm-profile",undefined,random,profile,role);
    // The historical mood distribution of aces is known; guides use the same
    // transparent approximation rather than pretending we know tournament rolls.
    const mood=weightedPick(["great","good","normal","bad","awful"] as const,
      value=>({great:33270,good:3215,normal:4613,bad:778,awful:709})[value],random);
    result.push({id,name:card.name,cardId:card.cardId,characterId:card.characterId,characterName:card.name,
      outfitTitle:card.outfitTitle,variant:card.variant,buildName:role==="debuffer"?"CM Debuffer":role==="runaway"?"CM Runaway":"CM Ace",
      stats,aptitudes,strategy,mood,uniqueSkillId:card.uniqueSkillId,uniqueSkillLevel:role==="debuffer"?3:random()<.8?4:5,skillIds});
  }
  return result;
}
