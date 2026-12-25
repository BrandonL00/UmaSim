import { describe, expect, it } from "vitest";
import { classifyGrade, credibleDetailsHeader, gradeFeatures, locatePaddedStatHeader, matchCroppedCard, reconcileStatReads, resolveStatCandidate } from "../features/race-sim/import/headerRecognition";
import model from "../features/race-sim/import/aptitudeModel.json";

describe("trained grade classifier", () => {
  it("classifies every class centroid consistently", () => {
    for (let i = 0; i < model.classes.length; i++) expect(classifyGrade(model.centroids[i])).toBe(model.classes[i]);
  });
  it("abstains on blank, solid, and out-of-distribution crops", () => {
    expect(classifyGrade(gradeFeatures(new Array(675).fill(255)))).toBeNull();
    expect(classifyGrade(gradeFeatures(new Array(675).fill(0)))).toBeNull();
    expect(classifyGrade(gradeFeatures(Array.from({length: 675}, (_, i) => i % 3 === 0 ? 255 : 0)))).toBeNull();
    expect(classifyGrade(null)).toBeNull();
  });
  it("uses identical feature geometry for flat RGB", () => {
    const f = gradeFeatures(Array.from({length: 675}, (_, i) => [100, 150, 200][i % 3]))!;
    expect(f).toHaveLength(88);
    expect(f[0]).toBeCloseTo(100 / 255);
    expect(f[1]).toBeCloseTo(150 / 255);
    expect(f[2]).toBeCloseTo(200 / 255);
    expect(f[87]).toBe(1);
  });
  it("does not accept a letterboxed green bar without grade evidence", () => {
    const width = 400, height = 700;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 180; y < 192; y++) for (let x = 70; x < 330; x++) {
      const i = (y * width + x) * 4;
      data[i] = 80; data[i + 1] = 210; data[i + 2] = 20;
    }
    expect(locatePaddedStatHeader({data, width, height} as ImageData)).toBeNull();
  });
  it("does not resurrect a raw OCR digit when localized recognition abstains", () => {
    expect(resolveStatCandidate("485", null, true)).toBe("");
    expect(resolveStatCandidate("485", "465", true)).toBe("465");
    expect(resolveStatCandidate("485", null, false)).toBe("485");
  });
  it("accepts agreeing digit views and abstains on confident disagreement", () => {
    expect(reconcileStatReads({text: "465", confidence: 99}, {text: "485", confidence: 99})).toBeNull();
    expect(reconcileStatReads({text: "465", confidence: 74}, {text: "465", confidence: 60})).toBe("465");
    expect(reconcileStatReads({text: "465", confidence: 60}, {text: "465", confidence: 60})).toBeNull();
    expect(reconcileStatReads({text: "4050", confidence: 99}, {text: "4050", confidence: 99})).toBeNull();
  });
  it("requires both independent details evidence and an identified card", () => {
    expect(credibleDetailsHeader("Speed Stamina Power Guts Wit")).toBe(false);
    expect(credibleDetailsHeader("Umamusume Details Speed Stamina Track Distance")).toBe(true);
    expect(credibleDetailsHeader("Speed Stamina Power Track Distance")).toBe(true);
    expect(matchCroppedCard("random title\nrandom name")).toBeNull();
  });
});
