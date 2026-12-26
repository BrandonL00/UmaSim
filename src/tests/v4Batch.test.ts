import { describe, expect, it } from "vitest";
import { catalog } from "../data/catalog";
import { simulateRaceBatch, simulateRaceBatchWithProgress, replayBatchRun } from "../domain/race/engines/v4/simulateRaceBatch";
const setup = {seed:"v4-compact-batch",trackId:catalog.tracks[0]!.id,groundCondition:"firm" as const,weather:"sunny" as const,runners:catalog.runners.slice(0,3)};
describe("V4 compact baseline", () => {
  it("preserves exact batch results and detailed diagnostic/replay entry points", async () => {
    const batch = simulateRaceBatch(setup,catalog,12);
    let callbacks=0;
    const asyncBatch=await simulateRaceBatchWithProgress(setup,catalog,12,{
      debugSkillsEveryRun:true,onRunComplete:(race,index)=>{
        callbacks++;
        expect(race.timeline.length).toBeGreaterThan(0);
        expect(race.skillDebug?.length).toBeGreaterThan(0);
        expect(race.placements).toEqual(batch.runs[index-1]!.placements);
      }, yieldEvery:12,
    });
    expect(callbacks).toBe(12);
    expect(asyncBatch).toEqual(batch);
    const replay=replayBatchRun(batch,catalog,7);
    expect(replay.timeline.length).toBeGreaterThan(0);
    expect(replay.placements).toEqual(batch.runs[6]!.placements);
    expect(replay.skillEvents).toEqual(batch.runs[6]!.skillEvents);
  });
});
