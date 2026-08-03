import { describe, expect, it } from "vitest";
import type { RuntimeRunner, StandingSnapshot } from "../domain/race/engines/v3/engineState";
import { buildTrafficSnapshot } from "../domain/race/engines/v3/traffic";

function runner(id: string, lane: number, distanceMeters: number) {
  return {
    build: { id },
    distanceMeters,
    spatial: { lane },
  } as RuntimeRunner;
}

describe("V3 spatial movement primitives", () => {
  it("uses continuous lane gaps for a documented front-block cap", () => {
    const self = runner("self", 0.1, 100);
    const blocker = runner("blocker", 0.12, 101);
    const standings: StandingSnapshot[] = [
      { runner: blocker, order: 1 },
      { runner: self, order: 2 },
    ];

    const traffic = buildTrafficSnapshot(standings, self);

    expect(traffic.frontRivalCount).toBe(1);
    expect(traffic.frontBlockSpeedCapFactor).toBeCloseTo(0.994, 8);
  });

  it("does not block a runner in a nearby but sufficiently different lane", () => {
    const self = runner("self", 0.1, 100);
    const outside = runner("outside", 0.3, 101);

    const traffic = buildTrafficSnapshot([
      { runner: outside, order: 1 },
      { runner: self, order: 2 },
    ], self);

    expect(traffic.frontRivalCount).toBe(0);
    expect(traffic.frontBlockSpeedCapFactor).toBe(1);
  });
});
