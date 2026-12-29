import generatedGlobalTracks from "./generated/gametoraGlobalTracks.json";
import type { ChampionsMeetingPreset, RacePreset } from "../domain/race-config/presets";

export const racePresets = generatedGlobalTracks.racePresets as RacePreset[];
// Official Global announcement; GameTora has not yet published the event
// record. The imported ID automatically supersedes this fallback when it does.
const announcedGlobalPresets: ChampionsMeetingPreset[] = [{
  id: "gt-cm-global-24",
  sourceEventId: 24,
  name: "Aries Cup",
  server: "global",
  resourceId: 4,
  start: Date.parse("2027-01-07T22:00:00Z") / 1000,
  end: null,
  announcementUrl: "https://x.com/umamusume_eng/status/2136584051721191496",
  trackId: "gt-10811",
  trackCandidateIds: ["gt-10811"],
  distanceMeters: 3200,
  surface: "turf",
  direction: "clockwise",
  season: "spring",
  weather: "sunny",
  groundCondition: "firm",
}];

export function mergeChampionsMeetingPresets(
  imported: ChampionsMeetingPreset[], announced: ChampionsMeetingPreset[],
): ChampionsMeetingPreset[] {
  const importedIds = new Set(imported.map(preset => preset.id));
  return [...imported, ...announced.filter(preset => !importedIds.has(preset.id))]
    .sort((left, right) => right.start - left.start || left.server.localeCompare(right.server));
}

export const championsMeetingPresets = mergeChampionsMeetingPresets(
  generatedGlobalTracks.championsMeetingPresets as ChampionsMeetingPreset[], announcedGlobalPresets,
);

export const presetDataMeta = {
  generatedAt: generatedGlobalTracks.generatedAt,
  source: generatedGlobalTracks.source,
  racePresetCount: racePresets.length,
  championsMeetingPresetCount: championsMeetingPresets.length,
};
