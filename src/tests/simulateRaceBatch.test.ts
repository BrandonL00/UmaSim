import { describe, expect, it } from "vitest";
import { catalog } from "../data/catalog";
import {
  createRaceBatchLogDocument,
  replayBatchRun,
  simulateRaceBatch,
  simulateRaceBatchWithProgress,
} from "../domain/race/engines/v2/simulateRaceBatch";

describe("simulateRaceBatch", () => {
  const setup = {
    seed: "batch-test",
    trackId: catalog.tracks[0].id,
    groundCondition: "firm" as const,
    weather: "sunny" as const,
    runners: catalog.runners.slice(0, 2),
  };

  it("is deterministic and produces per-runner aggregates", () => {
    const first = simulateRaceBatch(setup, catalog, 12);
    const second = simulateRaceBatch(setup, catalog, 12);

    expect(second.runners).toEqual(first.runners);
    expect(first.runs[0]?.seed).toBe("batch-test::analysis-1");
    expect(first.runners).toHaveLength(2);
    expect(first.runners.every((runner) => runner.winRate >= 0 && runner.winRate <= 100)).toBe(true);
    expect(first.runners.every((runner) => runner.skills.every((skill) => skill.activationRate >= 0))).toBe(true);
  });

  it("recreates an exact replay from a selected compact batch run", () => {
    const batch = simulateRaceBatch(setup, catalog, 12);
    const replay = replayBatchRun(batch, catalog, 7);
    const summary = batch.runs.find((run) => run.index === 7);

    expect(replay.seed).toBe(summary?.seed);
    expect(replay.placements).toEqual(summary?.placements);
    expect(replay.skillEvents).toEqual(summary?.skillEvents);
  });

  it("summarizes distributions and deterministic outlier replay targets", () => {
    const batch = simulateRaceBatch(setup, catalog, 12);

    for (const runner of batch.runners) {
      expect(runner.placeDistribution.reduce((sum, count) => sum + count, 0)).toBe(batch.runCount);
      expect(runner.finishTimeDistribution.reduce((sum, bin) => sum + bin.count, 0)).toBe(batch.runCount);

      const references = [
        runner.outliers.fastestWin,
        runner.outliers.slowestWin,
        runner.outliers.worstFinish,
        runner.outliers.representative,
      ].filter(Boolean);

      for (const reference of references) {
        const run = batch.runs.find((candidate) => candidate.index === reference!.runIndex);
        const placement = run?.placements.find((candidate) => candidate.runnerId === runner.runnerId);

        expect(placement).toMatchObject({ place: reference!.place, finishTime: reference!.finishTime });
      }
    }
  });

  it("reports exact completed-run progress without changing the seed family", async () => {
    const progress: number[] = [];
    const completedRuns: Array<{ index: number; seed: string }> = [];
    const batch = await simulateRaceBatchWithProgress(setup, catalog, 12, {
      onProgress: ({ completedRuns }) => progress.push(completedRuns),
      onRunComplete: (result, runIndex) => completedRuns.push({ index: runIndex, seed: result.seed }),
      yieldEvery: 12,
    });

    expect(progress).toEqual([0, 12]);
    expect(completedRuns).toEqual(batch.runs.map((run) => ({ index: run.index, seed: run.seed })));
    expect(batch).toEqual(simulateRaceBatch(setup, catalog, 12));
  });

  it("creates a versioned portable batch log", () => {
    const batch = simulateRaceBatch(setup, catalog, 12);
    const log = createRaceBatchLogDocument(batch);

    expect(log).toMatchObject({ version: 1, kind: "race-batch", batch });
    expect(new Date(log.exportedAt).valueOf()).not.toBeNaN();
  });
});
