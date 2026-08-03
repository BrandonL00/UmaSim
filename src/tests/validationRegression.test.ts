import { describe, expect, it } from "vitest";
import { getRaceEngine } from "../domain/race/engineRegistry";
import { runValidationScenario } from "../validation/assertions";
import { regressionScenarios } from "../validation/scenarios";

describe("validation regression layer", () => {
  const v2 = getRaceEngine("v2");

  for (const scenario of regressionScenarios) {
    it(scenario.id, () => {
      // These scenarios lock the V2 behavior they were authored against.
      const result = runValidationScenario(scenario, v2.simulateRace);

      expect(result.assertions.every((assertion) => assertion.ok)).toBe(true);
    });
  }
});
