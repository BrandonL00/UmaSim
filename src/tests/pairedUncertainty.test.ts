import { describe, it, expect } from "vitest";
import { pairedWinInterval, winEvidence } from "../domain/race/pairedUncertainty";
describe("paired win interval", () => {
  it("does not claim no effect when all observed pairs agree", () => {
    const interval = pairedWinInterval(0, 0, 25);
    expect(interval[0]).toBeCloseTo(-16.076, 1);
    expect(interval[1]).toBeCloseTo(16.076, 1);
    expect(winEvidence(interval)).toBe("uncertain");
    expect(pairedWinInterval(0, 0, 500)[1]).toBeLessThan(interval[1]);
  });
  it("treats a single negative win flip as uncertain", () => {
    expect(winEvidence(pairedWinInterval(0, 1, 25))).toBe("uncertain");
  });
  it("detects overwhelming simulated evidence in either direction and does not exceed 100pp", () => {
    const positive = pairedWinInterval(90, 1, 100);
    const negative = pairedWinInterval(1, 90, 100);
    expect(winEvidence(positive)).toBe("benefit");
    expect(winEvidence(negative)).toBe("harm");
    expect(positive[0]).toBeCloseTo(-negative[1]);
    expect(positive[1]).toBeCloseTo(-negative[0]);
    expect(pairedWinInterval(100, 0, 100)[1]).toBe(100);
    expect(pairedWinInterval(0, 100, 100)[0]).toBe(-100);
  });
  it("contains the point estimate and rejects impossible counts", () => {
    for (let g = 0; g <= 10; g++) for (let l = 0; l <= 10-g; l++) {
      const [lo, hi] = pairedWinInterval(g, l, 10);
      expect(lo).toBeLessThanOrEqual((g-l)*10);
      expect(hi).toBeGreaterThanOrEqual((g-l)*10);
    }
    expect(() => pairedWinInterval(5, 6, 10)).toThrow();
  });
});
