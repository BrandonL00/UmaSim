import { describe, expect, it } from "vitest";
import { catalog } from "../data/catalog";
import { defaultRaceEngineId } from "../config/raceEngine";
import { defaultRaceEngine, getRaceEngine } from "../domain/race/engineRegistry";
import { simulateRace as simulateV3Race } from "../domain/race/engines/v3/simulateRace";

const setup = {
  seed: "engine-registry-v1",
  trackId: catalog.tracks[0]!.id,
  groundCondition: "firm" as const,
  weather: "sunny" as const,
  runners: catalog.runners,
};

describe("race engine registry", () => {
  it("selects the isolated V3 engine by default", () => {
    expect(defaultRaceEngineId).toBe("v3");
    expect(defaultRaceEngine).toBe(getRaceEngine("v3"));
    expect(getRaceEngine("v1").id).toBe("v1");
    expect(getRaceEngine("v2").id).toBe("v2");
  });

  it("routes default simulations to V3", () => {
    expect(defaultRaceEngine.simulateRace(setup, catalog)).toEqual(simulateV3Race(setup, catalog));
  });
});
