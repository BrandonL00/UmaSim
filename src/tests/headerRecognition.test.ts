import { describe, expect, it } from "vitest";
import { classifyGrade, credibleDetailsHeader, gradeFeatures, matchCroppedCard } from "../features/race-sim/import/headerRecognition";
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
  it("requires both independent details evidence and an identified card", () => {
    expect(credibleDetailsHeader("Speed Stamina Power Guts Wit")).toBe(false);
    expect(credibleDetailsHeader("Umamusume Details Speed Stamina Track Distance")).toBe(true);
    expect(credibleDetailsHeader("Speed Stamina Power Track Distance")).toBe(true);
    expect(matchCroppedCard("random title\nrandom name")).toBeNull();
  });
});
