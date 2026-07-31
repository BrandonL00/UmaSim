import { describe, expect, it } from "vitest";
import { catalog } from "../data/catalog";
import { defaultRaceEngineId } from "../config/raceEngine";
import { defaultRaceEngine, getRaceEngine } from "../domain/race/engineRegistry";
import { simulateRace as simulateV2Race } from "../domain/race/engines/v2/simulateRace";

const setup = {
  seed: "engine-registry-v1",
  trackId: catalog.tracks[0]!.id,
  groundCondition: "firm" as const,
  weather: "sunny" as const,
  runners: catalog.runners,
};

describe("race engine registry", () => {
  it("selects the isolated V2 engine by default", () => {
    expect(defaultRaceEngineId).toBe("v2");
    expect(defaultRaceEngine).toBe(getRaceEngine("v2"));
    expect(getRaceEngine("v1").id).toBe("v1");
  });

  it("routes default simulations to V2", () => {
    expect(defaultRaceEngine.simulateRace(setup, catalog)).toEqual(simulateV2Race(setup, catalog));
  });
});
