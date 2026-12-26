import sourceMetadata from "../../../../data/generated/v4MechanicsMetadata.json";
import { createGlobalSkillEngineMap, globalSkillDataMeta, unmodeledSourceSkillOptions, type GlobalSkill, type GlobalSkillConditionGroup } from "../../../../data/skills";
import { globalTrackDataMeta } from "../../../../data/tracks";
import type { Track } from "./types";

type EffectMechanics = readonly [target: number, targetDetails: number, valueScale: number, additionalActivation: number];
type GroupMechanics = readonly [signature: string, timeScale: number, effects: readonly EffectMechanics[]];
type SkillMechanics = readonly [activation: number, ...groups: GroupMechanics[]];
type CourseMechanics = readonly [distance: number, corners: readonly (readonly [number, number, number])[], straights: readonly (readonly [number, number, number])[]];
type SourceOnlyRecord = {id:string; name:string; rarity:"normal"|"rare"; cost:number|null; iconId:number|null; activation:number; conditionGroups:GlobalSkillConditionGroup[]; mechanics:SkillMechanics};
const sourceOnly = (sourceMetadata as unknown as {sourceOnly?: SourceOnlyRecord[]}).sourceOnly ?? [];
const skills = {...Object.fromEntries(sourceOnly.map(record=>[record.id,record.mechanics])), ...(sourceMetadata.skills as unknown as Record<string, SkillMechanics>)};
const courses = sourceMetadata.courses as unknown as Record<string, CourseMechanics>;

type EnrichedGroup = GlobalSkillConditionGroup & { mechanics?: GroupMechanics };

function signature(g: GlobalSkillConditionGroup) {
  const s = JSON.stringify([g.condition ?? null, g.precondition ?? null, g.baseTimeMs ?? null,
    g.cooldownMs ?? null, g.effects.map(e => [e.type, e.value])]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

/** Signature guard: fresh catalogue changes must not inherit old target/scaling metadata.
 * Enrichment precedes owner-unique scaling, which retains the tagged group fields.
 */
export function getGroupMechanics(skill: GlobalSkill, group: GlobalSkillConditionGroup): GroupMechanics | undefined {
  if (sourceMetadata.source.skillsHash !== globalSkillDataMeta.source.manifestHash) return undefined;
  return (group as EnrichedGroup).mechanics ?? skills[skill.id]?.slice(1)
    .find((g): g is GroupMechanics => Array.isArray(g) && g[0] === signature(group));
}

export function withSkillMechanics(skill: GlobalSkill): GlobalSkill {
  return {
    ...skill,
    conditionGroups: skill.conditionGroups.map(group => ({
      ...group,
      mechanics: getGroupMechanics(skill, group),
    })),
  };
}

/** Shared source fallback is only for explicitly equipped source-only skills;
 * it is never inserted into the Global release catalog or generated opponents.
 */
export function createV4GlobalSkillEngineMap(): Map<string, GlobalSkill> {
  const result = new Map([...createGlobalSkillEngineMap()].map(([id, skill]) => [id, withSkillMechanics(skill)]));
  if (sourceMetadata.source.skillsHash !== globalSkillDataMeta.source.manifestHash) return result;
  for (const record of sourceOnly) {
    const id = `gt-${record.id}`;
    const option = unmodeledSourceSkillOptions.find(candidate=>candidate.id===id);
    if (!option || result.has(id)) continue;
    const skill: GlobalSkill = {
      id: record.id,name:record.name,oldEnglishName:option.aliases[0]??null,japaneseName:option.aliases[1]??null,
      description:option.description,oldEnglishDescription:null,japaneseDescription:null,rarity:record.rarity,
      rarityValue:record.rarity==="rare"?2:1,iconId:record.iconId,cost:record.cost,activation:record.activation,
      tags:option.tags,versionIds:[],prerequisiteIds:option.prerequisiteIds.map(id=>id.slice(3)),supersedesIds:option.supersedesIds.map(id=>id.slice(3)),
      conditionGroups:record.conditionGroups,geneVersion:null,sourceIds:{characterIds:[],characterEvoIds:[],scenarioIds:[]},
      availability:{globalReleased:false,hasGlobalConditionOverride:false,hasGlobalSourceOverride:false},
    };
    result.set(id, withSkillMechanics(skill));
  }
  return result;
}

/** 0 = no Wit roll (owner uniques and unconditional passives); 1 = pre-race roll.
 * Inherited skills can differ from the owner version.
 */
export function requiresWitCheck(skill: GlobalSkill): boolean {
  const metadata = skills[skill.id];
  return metadata && skill.conditionGroups.every(group => getGroupMechanics(skill, group))
    ? metadata[0] !== 0
    : skill.activation !== 0 && !skill.conditionGroups.every(group => group.baseTimeMs === -1);
}

type CourseGeometry = {
  corners: Array<{ startMeters: number; endMeters: number; number: number }>;
  straights: Array<{ startMeters: number; endMeters: number; frontType: number }>;
};
const courseCache = new WeakMap<Track, CourseGeometry>();
export function getCourseSkillGeometry(track: Track): CourseGeometry | undefined {
  const cached = courseCache.get(track);
  if (cached) return cached;
  const geometry = track.sourceCourseId === undefined ? undefined : courses[String(track.sourceCourseId)];
  if (!geometry || geometry[0] !== track.distanceMeters ||
      sourceMetadata.source.tracksHash !== globalTrackDataMeta.source.trackHash) return undefined;
  const result = {
    corners: geometry[1].map(([startMeters, endMeters, number]) => ({ startMeters, endMeters, number })),
    straights: geometry[2].map(([startMeters, endMeters, frontType]) => ({ startMeters, endMeters, frontType })),
  };
  courseCache.set(track, result);
  return result;
}
