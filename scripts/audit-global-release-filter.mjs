// Read-only audit: does not refresh the catalog or engine metadata.
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { stdin } from "node:process";
import path from "node:path";

const rawPath = process.argv[2];
const fixtureDir = process.argv[3];
if (!rawPath || process.argv.length > 4) {
  console.error("Usage: node scripts/audit-global-release-filter.mjs <pinned-skills.json|-> [external-fixture-directory]");
  process.exit(2);
}
const normalized = JSON.parse(await readFile(new URL("../src/data/generated/gametoraGlobalSkills.json", import.meta.url), "utf8"));
const pinnedHash = "da07981b";
if (normalized.source.manifestHash !== pinnedHash) {
  throw new Error(`Expected normalized snapshot ${pinnedHash}; found ${normalized.source.manifestHash}`);
}
const bytes = rawPath === "-"
  ? Buffer.concat(await (async () => { const chunks = []; for await (const chunk of stdin) chunks.push(chunk); return chunks; })())
  : await readFile(rawPath);
const payloadSha256 = createHash("sha256").update(bytes).digest("hex");
const pinnedSha256 = "da07981bb55d1ab1ef92270063144f7cb1d9a6b01543b9c10dca7e1753ffafc1";
if (payloadSha256 !== pinnedSha256) {
  throw new Error(`Pinned raw payload SHA-256 mismatch: ${payloadSha256}`);
}
const payload = JSON.parse(bytes);
const raw = Array.isArray(payload) ? payload : payload.value;
if (!Array.isArray(raw)) throw new Error("Unexpected raw skill record shape");
const byId = new Map(raw.map(row => [String(row.id), row]));
const current = new Map(normalized.skills.map(row => [String(row.id), row]));
if (byId.size !== raw.length || current.size !== normalized.skills.length || current.size !== normalized.count) {
  throw new Error("Duplicate IDs or inconsistent catalog count");
}

// GameTora's default Show Upcoming=false predicate checks an explicit per-record
// unreleased server list, not whether the record needs a localized override.
const isGlobal = row => Boolean(row.name_en) && !(row.unreleased ?? []).includes("en");
const legacy = row => Boolean(row.name_en) && (
  Boolean(row.loc?.en) || (row.versions ?? []).some(id => Boolean(byId.get(String(id))?.loc?.en))
);
const legacyIds = new Set(raw.filter(legacy).map(row => String(row.id)));
if (legacyIds.size !== current.size || [...current.keys()].some(id => !legacyIds.has(id))) {
  throw new Error("Legacy source predicate does not reproduce the normalized catalog; verify the pinned payload");
}
const selected = new Map(raw.filter(isGlobal).map(row => [String(row.id), row]));
const names = records => records
  .map(row => ({ id: String(row.id), name: row.name_en, rarity: row.rarity, unreleased: row.unreleased ?? [] }))
  .sort((a, b) => Number(a.id) - Number(b.id));
const additions = names([...selected.values()].filter(row => !current.has(String(row.id))));
const removals = names([...current.keys()].filter(id => !selected.has(id)).map(id => byId.get(id)));

const report = {
  source: normalized.source.skillsUrl,
  manifestHash: pinnedHash,
  payloadSha256,
  rawRows: raw.length,
  normalizedRows: current.size,
  legacyPredicateRows: legacyIds.size,
  sourceGlobalRows: selected.size,
  additions,
  removals,
};

// Optional: independently compare factual skill fields against locally cloned,
// external captured race fixtures. Never read or ship the embedded game data
// into UmaSim's runtime. This is a documentation audit, not engine validation.
if (fixtureDir) {
  const spiritIds = new Set(Array.from({ length: 5 }, (_, i) =>
    [String(210011 + 10 * i), String(210012 + 10 * i)]).flat());
  const simpleIds = new Set(["200071","200072","200112","200311","200391","210091","210101","210111","210121","210131","210141"]);
  const scalingIds = new Set(["210061", "210062", "210071", "210072", "210081", "210082"]);
  const additionIds = new Set(additions.map(row => row.id));
  const groupsFromSource = groups => groups.map(group => [
    group.condition ?? "", group.precondition ?? "", group.base_time ?? 0,
    group.time_scale ?? 1, group.cd ?? (group.base_time === -1 ? 0 : 5000000),
    group.effects.map(effect => [effect.type, effect.value, effect.value_scale ?? 1, effect.target ?? 1]),
  ]);
  const groupsFromCapture = alternatives => alternatives.map(group => [
    group.condition ?? "", group.precondition ?? "", group.baseDuration ?? 0,
    group.durationUsage, group.cooldown,
    group.effects.map(effect => [effect.type, effect.modifier, effect.valueUsage, effect.target]),
  ]);
  const tier = (value, thresholds) => {
    if (!Number.isFinite(value)) return null;
    const i = thresholds.findIndex(threshold => value < threshold);
    return i === -1 ? 4 : i;
  };
  const stats = {
    "10": { thresholds: [6,14,18,25], cases: new Set(), bins: [0,0,0,0,0], min: Infinity, max: -Infinity, missing: 0 },
    "12": { thresholds: [20000,50000,100000,160000], cases: new Set(), bins: [0,0,0,0,0], min: Infinity, max: -Infinity, missing: 0 },
    "13": { thresholds: [600,800,1000,1100], cases: new Set(), bins: [0,0,0,0,0], min: Infinity, max: -Infinity, missing: 0 },
  };
  let instances = 0;
  const cases = (await readdir(fixtureDir)).filter(file => file.endsWith(".json.gz")).sort();
  const count = new Map(), mismatch = [];
  const eligible = { releasedOnly: 0, existingV4Spirit: 0, plusSimple: 0, plusScaling: 0 };
  for (const file of cases) {
    const record = JSON.parse(gunzipSync(await readFile(path.join(fixtureDir, file))));
    const observed = new Set();
    for (const horse of record.input.horses) {
      for (const learned of horse.skills) {
        const id = String(learned.skillId);
        if (!additionIds.has(id)) continue;
        const source = byId.get(id);
        const captured = record.input.skillData[id];
        if (!captured) throw new Error(`Missing recorded skill definition for ${file}:${id}`);
        instances += 1;
        observed.add(id);
        count.set(id, (count.get(id) ?? 0) + 1);
        const matches = source.activation === captured.wisdomCheck && JSON.stringify(groupsFromSource(source.condition_groups)) === JSON.stringify(groupsFromCapture(captured.alternatives));
        if (!matches) mismatch.push({ file, id });
        if (scalingIds.has(id)) {
          const key = String(source.condition_groups[0].effects[0].value_scale);
          const row = stats[key];
          if (!row) throw new Error(`Unexpected scaling code ${key}`);
          row.cases.add(file);
          const value = key === "10" ? horse.careerWins : key === "12" ? horse.fans
            : Math.max(horse.speed, horse.stamina, horse.power, horse.guts, horse.wisdom);
          const index = tier(value, row.thresholds);
          if (index === null) row.missing++;
          else {
            row.bins[index]++;
            row.min = Math.min(row.min, value);
            row.max = Math.max(row.max, value);
          }
        }
      }
    }
    if (!observed.size) eligible.releasedOnly++;
    if ([...observed].every(id => spiritIds.has(id))) eligible.existingV4Spirit++;
    if ([...observed].every(id => spiritIds.has(id) || simpleIds.has(id))) eligible.plusSimple++;
    if ([...observed].every(id => spiritIds.has(id) || simpleIds.has(id) || scalingIds.has(id))) eligible.plusScaling++;
  }
  report.captures = {
    fixtures: cases.length,
    newlySelectedIdsObserved: count.size,
    missingV4IdsObserved: [...count.keys()].filter(id => !spiritIds.has(id)).sort((a, b) => Number(a) - Number(b)),
    equippedInstances: instances,
    metadataMismatches: mismatch,
    observedIds: [...count].sort((a, b) => Number(a[0]) - Number(b[0])).map(([id, occurrences]) => ({ id, name: byId.get(id).name_en, occurrences })),
    // These counts concern only the newly selected IDs; other import and engine
    // requirements can still make a fixture ineligible for a race benchmark.
    releaseIdEligibilityOnly: eligible,
    scalingInputs: Object.fromEntries(Object.entries(stats).map(([key, { cases, ...row }]) => [key, { ...row, cases: cases.size }])),
  };
}
console.log(JSON.stringify(report, null, 2));
