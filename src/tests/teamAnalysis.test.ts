import { describe, expect, it, vi } from "vitest";
import { catalog } from "../data/catalog";
import { generateOpponents } from "../data/generatedOpponents";
import { defaultRaceEngine } from "../domain/race/engineRegistry";
import type { RaceBatchResult } from "../domain/race/engines/v1/simulateRaceBatch";
import type { RaceSetup, RaceResult, Placement } from "../domain/race/engines/v1/types";
import { compareTeamMember, getTeamCandidateBlocker, isCmTeamField, replaceTeamMember, summarizeRaceTeams } from "../domain/race/teamAnalysis";
import type { StoredUma } from "../domain/uma/types";

const track = catalog.tracks.find(track => track.id === "gt-10504")!;
const ids = ["a1", "a2", "a3", "b1", "b2", "b3", "c1", "c2", "c3"];
const runners = generateOpponents({track, count: 9, seed: "team-test", strength: "standard"}).map((runner, i) => ({
  ...runner, id: ids[i]!, name: ids[i]!, teamId: ids[i]![0]!, popularityRank: i + 1, gateBlock: i % 8 + 1,
}));
const setup: RaceSetup = {
  seed: "team-base", trackId: track.id, weather: "sunny", groundCondition: "firm", season: "winter",
  teams: [{id:"a",name:"Team A",color:"#ff0000"},{id:"b",name:"Team B",color:"#00ff00"},{id:"c",name:"Team C",color:"#0000ff"}],
  runners,
};
const {mood: _mood, teamId: _teamId, gateBlock: _gateBlock, popularityRank: _popularityRank, ...baseCandidate} = runners[2]!;
const candidate: StoredUma = {...baseCandidate,id:"alternate",name:"Alt Support",stats:{...baseCandidate.stats,wit:baseCandidate.stats.wit-20},strategy:"end",skillIds:["gt-200791"]};
function makePlacements(order: string[], timesOffset = 0): Placement[] {
  return order.map((id, i) => ({ runnerId: id, runnerName:id, place:i+1, finishTime:100+(i+timesOffset)/2 }));
}
const baselineOrders = [
  ids,
  ["b1","c1","b2","a1","a2","c2","b3","a3","c3"],
  ["a2","b1","c1","a1","a3","b2","b3","c2","c3"],
];
const variantOrders = [
  ["a2","b1","a1","b2","a3","b3","c1","c2","c3"],
  ["a1","c1","b1","b2","a2","c2","b3","a3","c3"],
  ["a2","b1","c1","a1","a3","b2","b3","c2","c3"],
];
const batch: RaceBatchResult = {
  baseSeed:setup.seed,setup,runCount:3,runners:[],
  runs: baselineOrders.map((order,i) => ({index:i+1,seed:`seed-${i}`,placements:makePlacements(order),skillEvents:[]})),
};

describe("team analysis", () => {
  it("sums distinct winner counts but measures podiums jointly race-by-race", () => {
    const summary = summarizeRaceTeams(batch);
    const a = summary.find(team => team.key === "team:a")!;
    expect(a).toMatchObject({name:"Team A",wins:2,winRate:2/3*100,topThreeRate:2/3*100,averageBestPlace:2});
    expect(a.bestPlaceDistribution).toEqual([2,0,0,1,0,0,0,0,0]);
    expect(a.podiumCountDistribution).toEqual([1,1,0,1]);
    expect(a.members.map(member => member.wins)).toEqual([1,1,0]);
    expect(a.members.map(member => member.shareOfTeamWins)).toEqual([50,50,0]);
    expect(summary.reduce((sum, team) => sum + team.wins, 0)).toBe(batch.runCount);
    expect(summary.find(team=>team.key==="team:c")?.members.every(member=>member.shareOfTeamWins===null)).toBe(true);
    expect(isCmTeamField(setup)).toBe(true);
  });
  it("keeps unassigned entrants as singleton teams instead of inventing an alliance", () => {
    const mixed = { ...batch, setup:{...setup,runners: runners.map(r=>r.teamId==="a"?r:{...r,teamId:undefined})} };
    const summary = summarizeRaceTeams(mixed);
    expect(summary.filter(team=>!team.teamId)).toHaveLength(6);
    expect(summary.filter(team=>!team.teamId).every(team=>team.members.length===1)).toBe(true);
    expect(summary.reduce((sum, team) => sum + team.wins, 0)).toBe(3);
    expect(isCmTeamField(mixed.setup)).toBe(false);
  });
  it("rejects duplicate or malformed candidate/roster and placement evidence", () => {
    expect(getTeamCandidateBlocker(setup,"a3",{...candidate,characterId:runners[0]!.characterId})).toContain("outfit");
    expect(()=>replaceTeamMember(setup,"a3",{...candidate,id:"b1"})).toThrow("already racing");
    expect(()=>replaceTeamMember(setup,"missing",candidate)).toThrow("assigned");
    expect(()=>summarizeRaceTeams({...batch,runs:[{...batch.runs[0]!,placements:batch.runs[0]!.placements.slice(1)},...batch.runs.slice(1)]})).toThrow("missing entrants");
    expect(()=>summarizeRaceTeams({...batch,runs:[{...batch.runs[0]!,placements:batch.runs[0]!.placements.map(p=>({...p,place:1}))},...batch.runs.slice(1)]})).toThrow("invalid or duplicate");
  });
  it("keeps race slot metadata and leaves every unchanged entrant and stored candidate intact", () => {
    const old = structuredClone(setup);
    const originalCandidate = structuredClone(candidate);
    const variant = replaceTeamMember(setup,"a3",candidate);
    expect(variant.runners[2]).toEqual({...candidate,id:"a3",mood:runners[2]!.mood,teamId:"a",gateBlock:3,popularityRank:3});
    expect(variant.runners[2]!.stats).not.toBe(candidate.stats);
    for (const [i,r] of variant.runners.entries()) if (i!==2) expect(r).toBe(setup.runners[i]);
    expect(setup).toEqual(old);
    expect(candidate).toEqual(originalCandidate);
  });
  it("scores team wins, not support wins, with paired seeds and fixed other racers", async () => {
    const simulate = vi.fn((variant: RaceSetup): RaceResult => ({
      seed:variant.seed,tickSeconds:0.5,placements:makePlacements(variantOrders[Number(variant.seed.at(-1))]!),
      runners:[],timeline:[],warnings:[],skillEvents:[],
    }));
    const progress: number[] = [];
    const result = await compareTeamMember(batch,catalog,"a3",candidate,3,{engine:{...defaultRaceEngine,simulateRace:simulate},onProgress:p=>progress.push(p.completed)});
    expect(result).toMatchObject({baselineTeamWinRate:2/3*100,variantTeamWinRate:100,teamWinDeltaPp:1/3*100,winsGained:1,winsLost:0,baselineSlotWinRate:0,candidateWinRate:0,variantTeammateWinRate:100,baselineTeammateWinRate:2/3*100,winEvidence:"uncertain",baselineBestPlace:2,variantBestPlace:1});
    expect(result.teammateDeltas).toHaveLength(2);
    expect(simulate.mock.calls.map(([setup])=>setup.seed)).toEqual(batch.runs.map(run=>run.seed));
    for (const [variant] of simulate.mock.calls) {
      expect(variant.runners.filter(r=>r.id!=="a3")).toEqual(setup.runners.filter(r=>r.id!=="a3"));
      expect(variant.runners[2]!.id).toBe("a3");
      expect(variant.runners[2]!.popularityRank).toBe(setup.runners[2]!.popularityRank);
    }
    expect(progress).toEqual([0,1,2,3]);
  });
  it("validates run budget, and aborts after the first paired race with no partial result", async () => {
    const controller = new AbortController();
    const simulate = vi.fn(defaultRaceEngine.simulateRace);
    await expect(compareTeamMember(batch,catalog,"a3",candidate,4)).rejects.toThrow("sample count");
    await expect(compareTeamMember(batch,catalog,"a3",candidate,3,{
      engine:{...defaultRaceEngine,simulateRace:simulate},signal:controller.signal,
      onProgress:p=> {if(p.completed===1) controller.abort();},
    })).rejects.toMatchObject({name:"AbortError"});
    expect(simulate).toHaveBeenCalledTimes(1);
  });
  it("runs actual v4 nine-entry paired fields deterministically, including a same-build no-op", async () => {
    expect(defaultRaceEngine.id).toBe("v4");
    const actualBatch = defaultRaceEngine.simulateRaceBatch(setup,catalog,3);
    const snapshot = structuredClone(actualBatch);
    const first = await compareTeamMember(actualBatch,catalog,"a3",candidate,3);
    const again = await compareTeamMember(actualBatch,catalog,"a3",candidate,3);
    expect(again).toEqual(first);
    const noOp = await compareTeamMember(actualBatch,catalog,"a3",baseCandidate,3);
    expect(noOp.teamWinDeltaPp).toBe(0);
    expect(noOp.winsGained+noOp.winsLost).toBe(0);
    expect(noOp.teammateDeltas.every(d=>d.secondsSaved===0&&d.placesGained===0)).toBe(true);
    expect(actualBatch).toEqual(snapshot);
    expect(first.variant.runners[2]).toMatchObject({id:"a3",teamId:"a"});
    expect(first.seeds).toEqual(actualBatch.runs.map(run=>run.seed));
  },30000);
});
