import { describe, expect, it } from "vitest";
import { countWinners, runBatchBenchmark } from "../validation/benchmarks";
import { statisticalBenchmarks } from "../validation/scenarios";
import { getRaceEngine } from "../domain/race/engineRegistry";

describe("validation benchmark layer", () => {
  it("fast-runner-win-rate", () => {
    const benchmark = statisticalBenchmarks.find((candidate) => candidate.id === "fast-runner-win-rate");

    expect(benchmark).toBeDefined();

    // This is a historical V2 regression fixture. V3 has intentionally
    // changed early/middle speed behavior and receives its own formula tests.
    const result = runBatchBenchmark(benchmark!, getRaceEngine("v2"));
    const winners = countWinners(result);
    const fastWins = winners.get("fast-runner") ?? 0;

    expect(fastWins).toBeGreaterThanOrEqual(20);
  });
});
