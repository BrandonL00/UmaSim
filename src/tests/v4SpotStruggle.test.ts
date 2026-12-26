import { describe, expect, it } from "vitest";
import type { SpotParticipant } from "../domain/race/engines/v4/spotStruggle";
import {
  createSpotStruggleState, updateSpotStruggle, isSpotStruggling,
  spotStruggleDuration, spotStruggleHpMultiplier, spotStruggleTargetBonus,
} from "../domain/race/engines/v4/spotStruggle";
import { createPacemakerState, updatePacemaker } from "../domain/race/engines/v4/positionKeep";

const runner = (id: string, distanceMeters: number, lane = 0.1, isRunaway = false, strategy: SpotParticipant["strategy"] = "front"): SpotParticipant => ({
  id, distanceMeters, lane, strategy, isRunaway, guts: 1000, aptitude: "A",
});

describe("V4 Spot Struggle", () => {
  it("does not trigger until any runner reaches 150m and keeps groups separate by effective style", () => {
    const state = createSpotStruggleState();
    const a = runner("a", 149), b = runner("b", 147), loneRunaway = runner("runaway", 148, 0.1, true);
    updateSpotStruggle(state, [a,b,loneRunaway], 2000, 10);
    expect(state.front.triggered).toBe(false);
    a.distanceMeters = 150;
    updateSpotStruggle(state, [a,b,loneRunaway], 2000, 10.1);
    expect(isSpotStruggling(state, "a")).toBe(true);
    expect(isSpotStruggling(state, "b")).toBe(true);
    expect(isSpotStruggling(state, "runaway")).toBe(false);
    expect(state.front.activeUntil.get("a")).toBeCloseTo(10.1 + Math.sqrt(700000) * 0.012, 8);
  });

  it("requires proximity to the frontmost same style runner and excludes a lone front", () => {
    const state = createSpotStruggleState();
    updateSpotStruggle(state, [runner("a", 160), runner("b", 154), runner("c", 153)], 2000, 11);
    expect(state.front.triggered).toBe(false);
    updateSpotStruggle(state, [runner("a", 160), runner("b", 158, 0.3)], 2000, 11);
    expect(state.front.triggered).toBe(false);
  });

  it("uses strict regular/Runaway shared entry thresholds and distinct groups", () => {
    const a = runner("a", 160, 0.1, true);
    const b = runner("b", 156.25, 0.1, true);
    const state = createSpotStruggleState();
    updateSpotStruggle(state, [a,b], 2400, 8);
    expect(state.runaway.triggered).toBe(false);
    b.distanceMeters = 156.26;
    b.lane = 0.266;
    updateSpotStruggle(state, [a,b], 2400, 8.1);
    expect(state.runaway.triggered).toBe(false);
    b.lane = 0.264;
    updateSpotStruggle(state, [a,b], 2400, 8.2);
    expect(state.runaway.activeUntil.size).toBe(2);
    expect(state.front.activeUntil.size).toBe(0);
  });

  it("ends the whole group at the ninth section and never retriggers", () => {
    const state = createSpotStruggleState();
    const a = runner("a", 150), b = runner("b", 147);
    updateSpotStruggle(state, [a,b], 1200, 8);
    expect(state.front.activeUntil.size).toBe(2);
    a.distanceMeters = 400;
    b.distanceMeters = 399;
    updateSpotStruggle(state, [a,b], 1200, 15);
    expect(state.front.activeUntil.size).toBe(0);
    updateSpotStruggle(state, [runner("a", 160), runner("b", 159)], 1200, 16);
    expect(state.front.activeUntil.size).toBe(0);
  });

  it("allows natural timing expiry to differ per runner but cascades a distance exit for a pair", () => {
    const state = createSpotStruggleState();
    const a = runner("a", 150), b = runner("b", 149);
    b.guts = 500;
    updateSpotStruggle(state, [a,b], 2400, 10);
    updateSpotStruggle(state, [a,b], 2400, 19);
    expect(isSpotStruggling(state, "a")).toBe(true);
    expect(isSpotStruggling(state, "b")).toBe(false);
    const state2 = createSpotStruggleState();
    updateSpotStruggle(state2, [a,b], 2400, 10);
    a.distanceMeters = 155;
    updateSpotStruggle(state2, [a,b], 2400, 11);
    expect(state2.front.activeUntil.size).toBe(0);
  });

  it("uses published Guts and mutually-exclusive HP coefficients", () => {
    expect(spotStruggleDuration(1000, "S")).toBeCloseTo(Math.sqrt(700000)*0.012*1.1,8);
    expect(spotStruggleTargetBonus(1000)).toBeCloseTo(Math.pow(500000,0.6)*0.0001,8);
    expect(spotStruggleHpMultiplier(false,false)).toBe(1.4);
    expect(spotStruggleHpMultiplier(false,true)).toBe(3.6);
    expect(spotStruggleHpMultiplier(true,false)).toBe(3.5);
    expect(spotStruggleHpMultiplier(true,true)).toBe(7.7);
  });
});

describe("V4 pacemaker updates", () => {
  it("re-picks only when crossing a section, follows a later style after two leading re-picks", () => {
    const front = {build:{strategy:"front" as const},distanceMeters:0};
    const other = {build:{strategy:"front" as const},distanceMeters:0};
    const pace = {build:{strategy:"pace" as const},distanceMeters:0};
    const state = createPacemakerState<typeof front|typeof pace>();
    expect(updatePacemaker(state,[front,other,pace],2400)).toBe(front);
    other.distanceMeters = 20;
    expect(updatePacemaker(state,[other,front,pace],2400)).toBe(front);
    front.distanceMeters=100; other.distanceMeters=101; pace.distanceMeters=103;
    expect(updatePacemaker(state,[pace,other,front],2400)).toBe(other);
    other.distanceMeters=200; front.distanceMeters=201; pace.distanceMeters=203;
    expect(updatePacemaker(state,[pace,front,other],2400)).toBe(pace);
    front.distanceMeters=302; pace.distanceMeters=300;
    expect(updatePacemaker(state,[front,pace,other],2400)).toBe(front);
  });
});
