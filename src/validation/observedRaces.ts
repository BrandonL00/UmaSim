import { characterTemplates } from "../data/characters";
import { createV4GlobalSkillEngineMap } from "../domain/race/engines/v4/skillMetadata";
import type { RaceRunner, RaceSetup } from "../domain/race/engines/v4/types";
import { getRaceEngine, type RaceEngine, type BatchCatalog } from "../domain/race/engineRegistry";

/**
 * Observed-game outcomes are an external measurement, not an engine fixture.
 * All observations for a fixture are repeat races of the exact same known field,
 * including the entry order, conditions, moods, gates and popularity. Use one
 * fixture per race when those differ. Never backfill missing values with
 * simulated builds, assumed defaults, or derived outcomes.
 */
export type ObservedRace = {
  sourceRecordId: string;
  placements: { runnerId: string; place: number; finishTimeSeconds?: number }[];
  /** Optional official winner time, even when the other times are unknown. */
  winnerTimeSeconds?: number;
  /** Only set for genuinely complete activation logs, not a few visible events. */
  activatedSkills?: { runnerId: string; skillId: string }[];
};

export type ObservedRaceFixture = {
  id: string;
  split: "calibration" | "holdout";
  provenance: {
    kind: "game-room-record" | "game-replay" | "manual-game-log";
    sourceUrl: string;
    sourceDescription: string;
    region: "global";
    event: string;
    /** Date of game observation, not scrape date. */
    observedOn: string | null;
    /** Unknown capture date requires a pinned source release date and revision. */
    publishedOn?: string;
    sourceRevision?: string;
    /** Explicit null if source does not publish client version. */
    clientVersion: string | null;
    selectionNotes: string;
  };
  setup: Omit<RaceSetup, "seed" | "tickSeconds"> & {
    season: NonNullable<RaceSetup["season"]>;
    grade: number;
    teams: NonNullable<RaceSetup["teams"]>;
    runners: (RaceRunner & { gateBlock: number; popularityRank: number })[];
  };
  observations: ObservedRace[];
};

export type ObservedRaceCorpus = {
  schemaVersion: 1;
  kind: "observed-game-races";
  fixtures: ObservedRaceFixture[];
};

const knownSkills = createV4GlobalSkillEngineMap();
const knownCards = new Map(characterTemplates.map(card => [card.cardId, card]));
type Dict = Record<string, unknown>;
function fail(at: string, message: string): never {
  throw new Error(`${at}: ${message}`);
}
function obj(value: unknown, at: string): Dict {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(at, "expected an object");
  return value as Dict;
}
function arr(value: unknown, at: string): unknown[] {
  if (!Array.isArray(value)) fail(at, "expected an array");
  return value;
}
function str(value: unknown, at: string): string {
  if (typeof value !== "string" || !value.trim()) fail(at, "expected non-empty text");
  return value;
}
function member(value: unknown, allowed: readonly (string | number)[], at: string) {
  if (!allowed.includes(value as string | number)) fail(at, `expected one of ${allowed.join(", ")}`);
}
function int(value: unknown, min: number, max: number, at: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max)
    fail(at, `expected integer in [${min}, ${max}]`);
  return value;
}
function time(value: unknown, at: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) fail(at, "expected positive observed time in seconds");
  return value;
}
function unique<T>(xs: T[], at: string) {
  if (new Set(xs).size !== xs.length) fail(at, "contains duplicates");
}
function date(value: unknown, at: string) {
  const s = str(value, at);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s)
    fail(at, "expected a valid YYYY-MM-DD game observation date");
}
function validUrl(value: unknown, at: string) {
  try {
    const u = new URL(str(value, at));
    if (!["https:", "http:"].includes(u.protocol) || u.username || u.password) fail(at, "expected a non-credentialed HTTP(S) evidence URL");
  } catch {
    fail(at, "expected a non-credentialed HTTP(S) evidence URL");
  }
}
function ranks(value: unknown, keys: string[], at: string) {
  const a = obj(value, at);
  for (const k of keys) member(a[k], ["G", "F", "E", "D", "C", "B", "A", "S"], `${at}.${k}`);
}

function validateFixture(f: unknown, catalog: BatchCatalog, at: string) {
  const fixture = obj(f, at);
  str(fixture.id, at + ".id");
  member(fixture.split, ["calibration", "holdout"], at + ".split");
  const p = obj(fixture.provenance, at + ".provenance");
  member(p.kind, ["game-room-record", "game-replay", "manual-game-log"], at + ".provenance.kind");
  validUrl(p.sourceUrl, at + ".provenance.sourceUrl");
  member(p.region, ["global"], at + ".provenance.region");
  for (const k of ["sourceDescription", "event", "selectionNotes"])
    str(p[k], at + ".provenance." + k);
  if (p.observedOn === null) {
    date(p.publishedOn, at + ".provenance.publishedOn");
    str(p.sourceRevision, at + ".provenance.sourceRevision");
  } else date(p.observedOn, at + ".provenance.observedOn");
  if (p.clientVersion !== null) str(p.clientVersion, at + ".provenance.clientVersion");

  const setup = obj(fixture.setup, at + ".setup");
  if ("seed" in setup || "tickSeconds" in setup) fail(at + ".setup", "game outcomes must not choose simulation seeds or ticks");
  const track = catalog.tracks.find(t => t.id === setup.trackId);
  if (!track) fail(at + ".setup.trackId", "unknown Global course");
  member(setup.groundCondition, ["firm", "good", "soft", "heavy"], at + ".setup.groundCondition");
  member(setup.weather, ["sunny", "cloudy", "rainy", "snowy"], at + ".setup.weather");
  member(setup.season, ["spring", "summer", "fall", "winter", "cherryBlossom"], at + ".setup.season");
  int(setup.grade, 0, 1000, at + ".setup.grade");
  const teams = arr(setup.teams, at + ".setup.teams").map((value, i) => {
    const t = obj(value, `${at}.setup.teams[${i}]`);
    for (const k of ["id", "name", "color"]) str(t[k], `${at}.setup.teams[${i}].${k}`);
    return t.id as string;
  });
  unique(teams, at + ".setup.teams");
  const entries = arr(setup.runners, at + ".setup.runners");
  if (entries.length < 2 || entries.length > (track.laneCount ?? 18))
    fail(at + ".setup.runners", "field size outside the course's entrant capacity");
  const ids: string[] = [];
  const popularities: number[] = [];
  const skillsByRunner = new Map<string, Set<string>>();
  for (const [i, value] of entries.entries()) {
    const loc = `${at}.setup.runners[${i}]`;
    const r = obj(value, loc);
    const id = str(r.id, loc + ".id");
    ids.push(id);
    if (id.startsWith("generated-opponent-")) fail(loc + ".id", "generated opponents are not observations");
    for (const k of ["name", "characterName", "outfitTitle", "buildName"])
      str(r[k], loc + "." + k);
    if (r.variant !== null && typeof r.variant !== "string") fail(loc + ".variant", "expected string or null");
    const card = knownCards.get(int(r.cardId, 1, 99999999, loc + ".cardId"));
    if (!card) fail(loc + ".cardId", "unknown released Global card");
    if (r.characterId !== card.characterId) fail(loc + ".characterId", "does not match card ID");
    const owner = str(r.uniqueSkillId, loc + ".uniqueSkillId");
    if (!card.uniqueSkillCandidateIds.includes(owner) || !knownSkills.has(owner)) fail(loc + ".uniqueSkillId", "does not match known card owner unique");
    int(r.uniqueSkillLevel, 1, 6, loc + ".uniqueSkillLevel");
    const stats = obj(r.stats, loc + ".stats");
    for (const k of ["speed", "stamina", "power", "guts", "wit"]) int(stats[k], 1, 9999, loc + ".stats." + k);
    const a = obj(r.aptitudes, loc + ".aptitudes");
    ranks(a.surface, ["turf", "dirt"], loc + ".aptitudes.surface");
    ranks(a.distance, ["sprint", "mile", "medium", "long"], loc + ".aptitudes.distance");
    ranks(a.strategy, ["front", "pace", "late", "end"], loc + ".aptitudes.strategy");
    member(r.strategy, ["front", "pace", "late", "end"], loc + ".strategy");
    member(r.mood, ["awful", "bad", "normal", "good", "great"], loc + ".mood");
    const skills = arr(r.skillIds, loc + ".skillIds").map((s, j) => {
      const id = str(s, `${loc}.skillIds[${j}]`);
      if (!knownSkills.has(id)) fail(`${loc}.skillIds[${j}]`, "skill absent from v4 Global model");
      if (id === owner) fail(loc + ".skillIds", "owner unique must appear only in uniqueSkillId");
      return id;
    });
    unique(skills, loc + ".skillIds");
    if (r.unmappedSkillNames !== undefined && arr(r.unmappedSkillNames, loc + ".unmappedSkillNames").length)
      fail(loc + ".unmappedSkillNames", "cannot benchmark a build with unknown equipped skills");
    skillsByRunner.set(id, new Set([owner, ...skills]));
    int(r.gateBlock, 1, 8, loc + ".gateBlock");
    popularities.push(int(r.popularityRank, 1, entries.length, loc + ".popularityRank"));
    if (teams.length && !teams.includes(str(r.teamId, loc + ".teamId"))) fail(loc + ".teamId", "unknown race team");
    if (!teams.length && r.teamId !== undefined) fail(loc + ".teamId", "team not declared in setup");
  }
  unique(ids, at + ".setup.runners ids");
  unique(popularities, at + ".setup.runners popularity ranks");
  const obs = arr(fixture.observations, at + ".observations");
  if (!obs.length) fail(at + ".observations", "at least one game outcome is required");
  const recordIds: string[] = [];
  for (const [i, value] of obs.entries()) {
    const loc = `${at}.observations[${i}]`;
    const o = obj(value, loc);
    recordIds.push(str(o.sourceRecordId, loc + ".sourceRecordId"));
    const placements = arr(o.placements, loc + ".placements");
    if (placements.length !== ids.length) fail(loc + ".placements", "must contain every entrant exactly once");
    const seenIds: string[] = [];
    const places: number[] = [];
    const times = new Map<number, number>();
    for (const [j, value] of placements.entries()) {
      const row = obj(value, `${loc}.placements[${j}]`);
      const id = str(row.runnerId, loc + ".placements.runnerId");
      if (!ids.includes(id)) fail(loc + ".placements", "unknown entrant " + id);
      seenIds.push(id);
      const place = int(row.place, 1, ids.length, loc + ".placements.place");
      places.push(place);
      if (row.finishTimeSeconds !== undefined) times.set(place, time(row.finishTimeSeconds, loc + ".placements.finishTimeSeconds"));
    }
    unique(seenIds, loc + ".placements.runnerId");
    unique(places, loc + ".placements.place");
    if (times.size !== 0 && times.size !== ids.length)
      fail(loc + ".placements", "supply all entrant times or none; use winnerTimeSeconds for winner-only times");
    if (times.size) {
      for (let j = 2; j <= ids.length; j++) if (times.get(j)! < times.get(j - 1)!)
        fail(loc + ".placements", "finish times disagree with places");
    }
    if (o.winnerTimeSeconds !== undefined) {
      const winnerTime = time(o.winnerTimeSeconds, loc + ".winnerTimeSeconds");
      if (times.size && Math.abs(winnerTime - times.get(1)!) > 1e-8)
        fail(loc + ".winnerTimeSeconds", "disagrees with first-place time");
    }
    if (o.activatedSkills !== undefined) {
      const seen: string[] = [];
      for (const value of arr(o.activatedSkills, loc + ".activatedSkills")) {
        const row = obj(value, loc + ".activatedSkills[]");
        const id = str(row.runnerId, loc + ".activatedSkills.runnerId");
        const skill = str(row.skillId, loc + ".activatedSkills.skillId");
        if (!skillsByRunner.get(id)?.has(skill)) fail(loc + ".activatedSkills", "event references an unequipped or unknown skill");
        seen.push(JSON.stringify([id, skill]));
      }
      // An activation-rate observation is presence/absence, not count.
      unique(seen, loc + ".activatedSkills");
    }
  }
  unique(recordIds, at + ".observations sourceRecordId");
}

/** Throws on malformed/missing data. A cited claim still requires human source checking. */
export function parseObservedRaceCorpus(input: unknown, catalog: BatchCatalog): ObservedRaceCorpus {
  const root = obj(input, "corpus");
  member(root.schemaVersion, [1], "corpus.schemaVersion");
  member(root.kind, ["observed-game-races"], "corpus.kind");
  const fixtures = arr(root.fixtures, "corpus.fixtures");
  if (!fixtures.length) fail("corpus.fixtures", "no observed races; do not report validation");
  fixtures.forEach((f, i) => validateFixture(f, catalog, `corpus.fixtures[${i}]`));
  const typed = input as ObservedRaceCorpus;
  unique(typed.fixtures.map(f => f.id), "corpus fixture IDs");
  const recordKeys = typed.fixtures.flatMap(f => f.observations.map(o => JSON.stringify([f.provenance.sourceUrl, o.sourceRecordId])));
  unique(recordKeys, "corpus observation source URL/record pairs");
  return typed;
}

function mean(values: number[]): number {
  return values.reduce((sum, x) => sum + x, 0) / values.length;
}

export function wilson95(successes: number, samples: number): [number, number] {
  if (!Number.isInteger(samples) || samples <= 0 || !Number.isInteger(successes) || successes < 0 || successes > samples)
    throw new Error("Wilson interval requires integer 0 <= successes <= samples and samples > 0");
  const z = 1.959963984540054;
  const p = successes / samples;
  const denom = 1 + z * z / samples;
  const centre = (p + z * z / (2 * samples)) / denom;
  const radius = z * Math.sqrt(p * (1 - p) / samples + z * z / (4 * samples * samples)) / denom;
  return [Math.max(0, centre - radius), Math.min(1, centre + radius)];
}

function binomial(values: boolean[]) {
  const successes = values.filter(Boolean).length;
  return { successes, samples: values.length, rate: successes / values.length, interval95: wilson95(successes, values.length) };
}

function numeric(values: number[]) {
  if (!values.length) return null;
  const average = mean(values);
  const sd = values.length > 1 ? Math.sqrt(values.reduce((s, x) => s + (x - average) ** 2, 0) / (values.length - 1)) : null;
  return { samples: values.length, mean: average, sampleSD: sd, min: Math.min(...values), max: Math.max(...values) };
}

function numericCompare(observed: number[], simulated: number[]) {
  const o = numeric(observed), s = numeric(simulated);
  return { observed: o, simulated: s, meanError: o && s ? s.mean - o.mean : null, absoluteMeanError: o && s ? Math.abs(s.mean - o.mean) : null };
}

function distribution(places: number[], count: number) {
  return Array.from({ length: count }, (_, i) => places.filter(p => p === i + 1).length / places.length);
}
function totalVariation(a: number[], b: number[]) {
  return a.reduce((sum, x, i) => sum + Math.abs(x - b[i]!), 0) / 2;
}
function compareRate(observed: boolean[], simulated: boolean[]) {
  const o = observed.length ? binomial(observed) : null;
  const s = binomial(simulated);
  return { observed: o, simulated: s, absoluteRateError: o ? Math.abs(o.rate - s.rate) : null };
}

function observedWinner(o: ObservedRace) {
  return o.placements.find(p => p.place === 1)!;
}

export function compareObservedFixture(fixture: ObservedRaceFixture, catalog: BatchCatalog, simulationSamples: number, seedNamespace: string, engine: RaceEngine = getRaceEngine("v4")) {
  int(simulationSamples, 1, 1000, "simulationSamples");
  str(seedNamespace, "seedNamespace");
  // Never search for a matching seed. Simulate once per predetermined seed with the exact field.
  const sim = Array.from({ length: simulationSamples }, (_, i) => {
    const { placements, skillEvents, warnings } = engine.simulateRace({
      ...fixture.setup, seed: `observed-validation:v1:${seedNamespace}:${fixture.id}:${i + 1}`,
    }, catalog);
    return { placements, skillEvents, warnings };
  });
  const badRaces = sim.filter(r => r.warnings.some(w => w.code === "max_time_reached")).length;
  if (badRaces) fail(fixture.id, `${badRaces} simulated races did not finish; do not compare cutoff times as observations`);
  const expectedIds = fixture.setup.runners.map(r => r.id);
  for (const r of sim) {
    if (r.placements.length !== expectedIds.length || new Set(r.placements.map(p => p.runnerId)).size !== expectedIds.length ||
      r.placements.some(p => !expectedIds.includes(p.runnerId) || !Number.isFinite(p.finishTime) || p.finishTime <= 0))
      fail(fixture.id, "engine returned incomplete or invalid placements");
  }
  const obs = fixture.observations;
  const completeLogs = obs.filter(o => o.activatedSkills !== undefined);
  const winners = sim.map(r => r.placements.find(p => p.place === 1)!);
  const observedWinners = obs.map(observedWinner);
  const runners = fixture.setup.runners.map(r => {
    const actual = obs.map(o => o.placements.find(p => p.runnerId === r.id)!);
    const predicted = sim.map(s => s.placements.find(p => p.runnerId === r.id)!);
    const obsPlaces = actual.map(p => p.place), simPlaces = predicted.map(p => p.place);
    const observedDist = distribution(obsPlaces, expectedIds.length), simulatedDist = distribution(simPlaces, expectedIds.length);
    const actualTimes = actual.flatMap(p => p.finishTimeSeconds === undefined ? [] : [p.finishTimeSeconds]);
    const observedGaps = obs.flatMap((o, i) => {
      const t = actual[i]!.finishTimeSeconds, winner = observedWinner(o).finishTimeSeconds;
      return t === undefined || winner === undefined ? [] : [t - winner];
    });
    const finishTime = numericCompare(actualTimes, predicted.map(p => p.finishTime));
    const gapToWinner = numericCompare(observedGaps, predicted.map((p, i) => p.finishTime - winners[i]!.finishTime));
    const win = compareRate(obsPlaces.map(p => p === 1), simPlaces.map(p => p === 1));
    const activation = completeLogs.length ? [r.uniqueSkillId, ...r.skillIds].map(skillId => ({
      skillId,
      ...compareRate(
        completeLogs.map(o => o.activatedSkills!.some(s => s.runnerId === r.id && s.skillId === skillId)),
        sim.map(s => s.skillEvents.some(e => e.runnerId === r.id && e.skillId === skillId)),
      ),
    })) : [];
    return {
      runnerId: r.id, cardId: r.cardId, strategy: r.strategy,
      win, place: numericCompare(obsPlaces, simPlaces),
      placeDistribution: { observed: observedDist, simulated: simulatedDist, totalVariation: totalVariation(observedDist, simulatedDist) },
      finishTime, gapToWinner, activation,
    };
  });
  // Proper multiclass scores against observed winners. Half-event
  // Dirichlet smoothing keeps log loss defined with finite Monte Carlo samples.
  const probs = new Map(runners.map(r => [r.runnerId,
    (r.win.simulated.successes + 0.5) / (simulationSamples + expectedIds.length * 0.5)]));
  const winnerBrier = mean(observedWinners.map(w =>
    runners.reduce((sum, r) => sum + (probs.get(r.runnerId)! - Number(r.runnerId === w.runnerId)) ** 2, 0)));
  const winnerLogLoss = mean(observedWinners.map(w => -Math.log(probs.get(w.runnerId)!)));
  const winnerTime = numericCompare(obs.flatMap(o => {
    const t = o.winnerTimeSeconds ?? observedWinner(o).finishTimeSeconds;
    return t === undefined ? [] : [t];
  }), winners.map(w => w.finishTime));
  const countByWarning: Record<string, number> = {};
  for (const race of sim) for (const warning of new Set(race.warnings.map(w => w.code)))
    countByWarning[warning] = (countByWarning[warning] ?? 0) + 1;
  return {
    fixtureId: fixture.id, provenance: fixture.provenance, split: fixture.split, trackId: fixture.setup.trackId,
    observedRaces: obs.length, simulatedRaces: simulationSamples, observedCompleteActivationLogs: completeLogs.length,
    winnerBrier, winnerLogLoss, equalOddsBaseline: { winnerBrier: 1 - 1 / expectedIds.length, winnerLogLoss: Math.log(expectedIds.length) },
    meanAbsolutePlaceError: mean(runners.map(r => r.place.absoluteMeanError!)),
    meanAbsoluteWinRateError: mean(runners.map(r => r.win.absoluteRateError!)),
    meanPlacementTotalVariation: mean(runners.map(r => r.placeDistribution.totalVariation)),
    winnerTime, runners, simulatedWarningRaceCounts: countByWarning,
  };
}

type FixtureComparison = ReturnType<typeof compareObservedFixture>;
export function summarizeObservedComparisons(comparisons: FixtureComparison[]) {
  if (!comparisons.length) throw new Error("No observed fixtures in selected split; no accuracy claim is possible.");
  const total = comparisons.reduce((sum, f) => sum + f.observedRaces, 0);
  const weighted = (metric: (f: FixtureComparison) => number) =>
    comparisons.reduce((sum, f) => sum + metric(f) * f.observedRaces, 0) / total;
  return {
    fixtures: comparisons.length, observedRaces: total,
    simulatedRaces: comparisons.reduce((sum, f) => sum + f.simulatedRaces, 0),
    winnerBrier: weighted(f => f.winnerBrier), winnerLogLoss: weighted(f => f.winnerLogLoss),
    equalOddsBaseline: { winnerBrier: weighted(f => f.equalOddsBaseline.winnerBrier), winnerLogLoss: weighted(f => f.equalOddsBaseline.winnerLogLoss) },
    meanAbsolutePlaceError: weighted(f => f.meanAbsolutePlaceError),
    meanAbsoluteWinRateError: weighted(f => f.meanAbsoluteWinRateError),
    meanPlacementTotalVariation: weighted(f => f.meanPlacementTotalVariation),
    // Time metrics cannot be pooled as if missing times were measurements.
    observedWinnerTimes: comparisons.reduce((sum, f) => sum + (f.winnerTime.observed?.samples ?? 0), 0),
    meanAbsoluteWinnerTimeErrorSeconds: pooledNumericError(comparisons.map(f => f.winnerTime)),
    meanAbsoluteRunnerTimeErrorSeconds: pooledNumericError(comparisons.flatMap(f => f.runners.map(r => r.finishTime))),
    meanAbsoluteGapErrorSeconds: pooledNumericError(comparisons.flatMap(f => f.runners.map(r => r.gapToWinner))),
    completeActivationLogs: comparisons.reduce((sum, f) => sum + f.observedCompleteActivationLogs, 0),
    activationObservations: comparisons.reduce((sum, f) => sum + f.runners.reduce((n, r) => n + r.activation.reduce((nn, a) => nn + (a.observed?.samples ?? 0), 0), 0), 0),
  };
}

function pooledNumericError(rows: ReturnType<typeof numericCompare>[]) {
  const usable = rows.filter(row => row.observed !== null && row.absoluteMeanError !== null);
  const observations = usable.reduce((s, row) => s + row.observed!.samples, 0);
  return observations ? usable.reduce((s, row) => s + row.observed!.samples * row.absoluteMeanError!, 0) / observations : null;
}
