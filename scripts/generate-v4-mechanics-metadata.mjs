// Recover factual numeric game data already present in the pinned GameTora
// payload, but not retained by the legacy importers. Do not modify legacy
// normalized catalog/geometry: V1–V3 replay snapshots stay untouched.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const dir = process.env.UMA_METADATA_DIR ?? "src/data/generated";
const skills = JSON.parse(await readFile(`${dir}/gametoraGlobalSkills.json`, "utf8"));
const tracks = JSON.parse(await readFile(`${dir}/gametoraGlobalTracks.json`, "utf8"));
async function load(url, local) {
  if (local) return JSON.parse(await readFile(local, "utf8"));
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} fetching ${url}`);
  return response.json();
}
const skillPayload = await load(skills.source.skillsUrl, process.argv[2]);
const venues = await load(tracks.source.tracksUrl, process.argv[3]);
const rawSkills = new Map((Array.isArray(skillPayload) ? skillPayload : skillPayload.value).map(s => [String(s.id), s]));
function signature(g) {
  return JSON.stringify([g.condition ?? null, g.precondition ?? null, g.baseTimeMs ?? null,
    g.cooldownMs ?? null, g.effects.map(e => [e.type, e.value])]);
}
function fnv(s) {
  let h = 2166136261;
  for (let i=0;i<s.length;i++) { h ^= s.charCodeAt(i); h=Math.imul(h,16777619); }
  return (h>>>0).toString(16);
}
const skillsMeta = {};
function addSkill(norm, rawGroups, activation) {
  if (norm.conditionGroups.length !== rawGroups?.length) throw new Error(`Group count mismatch ${norm.id}`);
  const groups = norm.conditionGroups.map((g,i) => {
    const r = rawGroups[i];
    const rawNormalized = { condition:r.condition, precondition:r.precondition, baseTimeMs:r.base_time, cooldownMs:r.cd, effects:r.effects };
    if (signature(rawNormalized) !== signature(g)) throw new Error(`Group mismatch ${norm.id} #${i}`);
    // Store only supplemental behavior fields, never descriptions or code.
    const effects = r.effects.map(e => [e.target ?? 1, e.target_details ?? 0, e.value_scale ?? 0, e.additional_activation ?? 0]);
    return [fnv(signature(g)), r.time_scale ?? 0, effects];
  });
  skillsMeta[norm.id] = [activation ?? 1, ...groups];
}
for (const s of skills.skills) {
  const raw = rawSkills.get(s.id);
  const en = raw.loc?.en;
  addSkill(s, en?.condition_groups ?? raw.condition_groups, en?.activation ?? raw.activation);
  if (s.geneVersion) {
    const gene = raw.gene_version, eng = en?.gene_version;
    addSkill(s.geneVersion, eng?.condition_groups ?? gene.condition_groups, eng?.activation ?? gene.activation);
  }
}
// Explicitly recognized Aoharu spirit-family names can appear on user builds
// even without a server-specific record in GameTora. Retain source-only
// numerical behavior separately; do not mark them Global-released.
const sourceOnly = [];
for (const id of ["210011","210012","210021","210022","210031","210032","210041","210042","210051","210052"]) {
  if (skillsMeta[id]) continue; // Official catalog takes precedence on a later refresh.
  const raw = rawSkills.get(id);
  if (!raw || !raw.name_en || !Array.isArray(raw.condition_groups)) throw new Error(`Missing source-only skill ${id}`);
  const conditionGroups = raw.condition_groups.map(g=>({
    condition:g.condition??null,precondition:g.precondition??null,baseTimeMs:g.base_time??null,cooldownMs:g.cd??null,
    effects:g.effects.map(e=>({type:e.type,value:e.value})),
  }));
  addSkill({id,conditionGroups},raw.condition_groups,raw.activation);
  sourceOnly.push({id,name:raw.name_en,rarity:raw.rarity===2?"rare":"normal",cost:raw.cost??null,iconId:raw.iconid??null,
    activation:raw.activation??1,conditionGroups,mechanics:skillsMeta[id]});
  delete skillsMeta[id];
}
const rawCourses = new Map(venues.flatMap(v => v.courses).map(c=>[c.id,c]));
const coursesMeta = {};
for (const track of tracks.tracks) {
  const raw = rawCourses.get(track.sourceCourseId);
  if (!raw || raw.length !== track.distanceMeters) throw new Error(`Course mismatch ${track.id}`);
  coursesMeta[track.sourceCourseId] = [raw.length,
    raw.corners.map(c => [c.start,c.end,c.number]),
    raw.straights.map(s=>[s.start,s.end,s.frontType])];
}
const result = { source: { skillsUrl:skills.source.skillsUrl, tracksUrl:tracks.source.tracksUrl,
  skillsHash:skills.source.manifestHash, tracksHash:tracks.source.trackHash }, skills:skillsMeta, courses:coursesMeta, sourceOnly };
const json = JSON.stringify(result);
await writeFile(`${dir}/v4MechanicsMetadata.json`, json+"\n");
console.log(`Wrote ${Object.keys(skillsMeta).length} skills and ${Object.keys(coursesMeta).length} courses; ${json.length} bytes; sha256=${createHash("sha256").update(json).digest("hex")}`);
