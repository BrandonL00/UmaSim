import { describe, expect, it } from "vitest";
import { defaultRaceEngine } from "../domain/race/engineRegistry";
import { runValidationScenario } from "../validation/assertions";
import { mechanicScenarios } from "../validation/scenarios";

describe("validation mechanics layer", () => {
  for (const scenario of mechanicScenarios) {
    it(scenario.id, () => {
      const result = runValidationScenario(scenario, defaultRaceEngine.simulateRace);

      expect(result.assertions.every((assertion) => assertion.ok)).toBe(true);
    });
  }
});
