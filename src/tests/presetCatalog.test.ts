import { describe, expect, it } from "vitest";
import { championsMeetingPresets, mergeChampionsMeetingPresets, presetDataMeta, racePresets } from "../data/presets";
import { formatChampionsMeetingPresetName } from "../domain/race-config/presets";
import { globalTracks } from "../data/tracks";

describe("race preset catalog", () => {
  const trackIds = new Set(globalTracks.map((track) => track.id));

  it("contains the imported Global race catalog", () => {
    expect(racePresets.length).toBeGreaterThanOrEqual(285);
    expect(presetDataMeta.racePresetCount).toBe(racePresets.length);
    expect(new Set(racePresets.map(({ id }) => id)).size).toBe(racePresets.length);
    expect(racePresets.every((preset) => trackIds.has(preset.trackId))).toBe(true);
    expect(racePresets.every((preset) => preset.bannerId)).toBe(true);
  });

  it("preserves the Global and JP Champions Meeting archive", () => {
    expect(championsMeetingPresets.length).toBeGreaterThanOrEqual(63);
    expect(presetDataMeta.championsMeetingPresetCount).toBe(championsMeetingPresets.length);
    expect(new Set(championsMeetingPresets.map(({ id }) => id)).size).toBe(championsMeetingPresets.length);
    expect(championsMeetingPresets.some((preset) => preset.server === "global")).toBe(true);
    expect(championsMeetingPresets.some((preset) => preset.server === "jp")).toBe(true);

    for (const preset of championsMeetingPresets) {
      expect(preset.trackCandidateIds.every((trackId) => trackIds.has(trackId))).toBe(true);
    }
  });

  it("keeps exact race conditions for applyable Champions Meetings", () => {
    const applyable = championsMeetingPresets.filter((preset) => preset.trackId);

    expect(applyable.length).toBeGreaterThan(0);
    for (const preset of applyable) {
      expect(trackIds.has(preset.trackId!)).toBe(true);
      expect(preset.season).not.toBeNull();
      expect(preset.weather).not.toBeNull();
      expect(preset.groundCondition).not.toBeNull();
    }
  });

  it("applies the Global CM23 Pisces Cup conditions, not the older Pisces Cup", () => {
    const preset = championsMeetingPresets.find(({ id }) => id === "gt-cm-global-23");

    expect(preset).toMatchObject({
      name: "Pisces Cup", trackId: "gt-10504", distanceMeters: 2000,
      direction: "clockwise", surface: "turf", season: "spring",
      weather: "sunny", groundCondition: "firm",
    });
    expect(globalTracks.find(({ id }) => id === preset?.trackId)?.name).toBe("Nakayama 2000m Turf (Inner)");
  });

  it("applies Global CM24 Aries Cup on the Kyoto outer 3200m course", () => {
    const preset = championsMeetingPresets.find(({ id }) => id === "gt-cm-global-24");
    expect(preset).toMatchObject({
      name: "Aries Cup", trackId: "gt-10811", distanceMeters: 3200,
      direction: "clockwise", surface: "turf", season: "spring",
      weather: "sunny", groundCondition: "firm",
      start: Date.parse("2027-01-07T22:00:00Z") / 1000,
    });
    expect(globalTracks.find(({ id }) => id === preset?.trackId)?.name).toBe("Kyoto 3200m Turf (Outer)");
    expect(championsMeetingPresets.filter(p => p.id === preset?.id)).toHaveLength(1);
    const imported = {...preset!, end: 1800000000, announcementUrl: undefined};
    expect(mergeChampionsMeetingPresets([imported], [preset!])).toEqual([imported]);
  });

  it("labels Champions Meeting presets by their server timeline and event number", () => {
    const firstGlobal = championsMeetingPresets.find((preset) => preset.server === "global" && preset.sourceEventId === 1);
    const firstJapan = championsMeetingPresets.find((preset) => preset.server === "jp" && preset.sourceEventId === 1);

    expect(firstGlobal && formatChampionsMeetingPresetName(firstGlobal)).toBe("CM1 — Taurus Cup");
    expect(firstJapan && formatChampionsMeetingPresetName(firstJapan)).toBe("JP CM1 — Taurus Cup");
  });
});
