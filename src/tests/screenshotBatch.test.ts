import { describe, expect, it } from "vitest";
import { emptyScreenshotDraft } from "../data/screenshotImport";
import { compareScreenshotBuilds, mergeBatchHeaders, uniqueSkillNames } from "../features/race-sim/import/screenshotBatch";
const a=()=>({...emptyScreenshotDraft(),character:"Kitasan Black",variant:"new_year",stats:{speed:"1347",stamina:"768",power:"1225",guts:"1222",wit:"955"},skills:"Focus"});
const wrap=(draft:ReturnType<typeof emptyScreenshotDraft>)=>({draft,text:"",confidence:90,warnings:[]});
describe("screenshot batch identity",()=>{
 it("accepts repeated matching header, merges unique partial skill lists",()=>{
   const next={...a(),stats:{...a().stats,wit:""},skills:"Focus\nGroundwork"};
   const merged=mergeBatchHeaders([wrap(a()),wrap(next)]);
   expect(merged.accepted).toEqual([0,1]);expect(merged.draft.skills).toBe("Focus\nGroundwork");
 });
 it("refuses different builds of same card",()=>{
   const next={...a(),stats:{...a().stats,speed:"1467"},skills:"Groundwork"};
   const merged=mergeBatchHeaders([wrap(a()),wrap(next)]);
   expect(merged.accepted).toEqual([0]);expect(merged.draft.skills).toBe("Focus");
   expect(merged.warnings.join(" ")).toContain("speed");
 });
 it("refuses to silently attach a skill panel with no recognizable repeated identity",()=>{
   expect(compareScreenshotBuilds(a(),emptyScreenshotDraft()).verified).toBe(false);
 });
 it("deduplicates without collapsing circle rank variants",()=>{
   expect(uniqueSkillNames(["Focus"," focus ","Right-Handed ○","Right-Handed ◎"])).toEqual(["Focus","Right-Handed ○","Right-Handed ◎"]);
 });
});
