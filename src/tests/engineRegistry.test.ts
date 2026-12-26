import { describe, expect, it } from "vitest";
import { catalog } from "../data/catalog";
import { defaultRaceEngineId } from "../config/raceEngine";
import { defaultRaceEngine, getRaceEngine } from "../domain/race/engineRegistry";
import { simulateRace as simulateV4Race } from "../domain/race/engines/v4/simulateRace";

const setup = {
  seed: "engine-registry-v1",
  trackId: catalog.tracks[0]!.id,
  groundCondition: "firm" as const,
  weather: "sunny" as const,
  runners: catalog.runners,
};

describe("race engine registry", () => {
  it("selects the isolated V4 engine by default", () => {
    expect(defaultRaceEngineId).toBe("v4");
    expect(defaultRaceEngine).toBe(getRaceEngine("v4"));
    expect(getRaceEngine("v1").id).toBe("v1");
    expect(getRaceEngine("v2").id).toBe("v2");
    expect(getRaceEngine("v3").id).toBe("v3");
  });

  it("routes default simulations to V4", () => {
    expect(defaultRaceEngine.simulateRace(setup, catalog)).toEqual(simulateV4Race(setup, catalog));
  });
});
