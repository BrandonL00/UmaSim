import { BarChart3, Dices, Gauge, LoaderCircle, Medal, Play, Route } from "lucide-react";
import { useMemo } from "react";
import type { GroundCondition, RaceSeason, Track, Weather } from "../../../domain/race/engines/v2/types";

export const batchRunCounts = [25, 100, 500] as const;
export type BatchRunCount = (typeof batchRunCounts)[number];

const tickRateOptions = [
  { value: 0.5, label: "0.5s (default)" },
  { value: 0.1, label: "0.1s" },
  { value: 1 / 30, label: "1/30s" },
  { value: 1 / 60, label: "1/60s" },
] as const;

const groundConditions: GroundCondition[] = ["firm", "good", "soft", "heavy"];
const weatherConditions: Weather[] = ["sunny", "cloudy", "rainy", "snowy"];
const seasons: RaceSeason[] = ["spring", "summer", "fall", "winter", "cherryBlossom"];

export type SetupPanelProps = {
  batchRunCount: BatchRunCount;
  rosterSummary: string;
  canRun: boolean;
  groundCondition: GroundCondition;
  isSimulating: boolean;
  onBatchRunCountChange: (count: BatchRunCount) => void;
  onGroundConditionChange: (condition: GroundCondition) => void;
  onOpenChampionsMeetingPresets: () => void;
  onOpenRacePresets: () => void;
  onOpenTrackDetails: () => void;
  onRandomizeSeed: () => void;
  onRunAnalysis: () => void;
  onRunReplay: () => void;
  onSeedChange: (seed: string) => void;
  onSeasonChange: (season: RaceSeason) => void;
  onTickSecondsChange: (tickSeconds: number) => void;
  onTrackChange: (trackId: string) => void;
  onWeatherChange: (weather: Weather) => void;
  selectedPreset: {
    detail: string;
    imageAlt: string;
    imageUrl: string;
    name: string;
    type: "Champions Meeting" | "Race preset";
  } | null;
  seed: string;
  season: RaceSeason;
  tickSeconds: number;
  track: Track;
  trackId: string;
  tracks: Track[];
  weather: Weather;
};

export function SetupPanel({
  batchRunCount,
  rosterSummary,
  canRun,
  groundCondition,
  isSimulating,
  onBatchRunCountChange,
  onGroundConditionChange,
  onOpenChampionsMeetingPresets,
  onOpenRacePresets,
  onOpenTrackDetails,
  onRandomizeSeed,
  onRunAnalysis,
  onRunReplay,
  onSeedChange,
  onSeasonChange,
  onTickSecondsChange,
  onTrackChange,
  onWeatherChange,
  selectedPreset,
  seed,
  season,
  tickSeconds,
  track,
  trackId,
  tracks,
  weather,
}: SetupPanelProps) {
  const trackGroups = useMemo(
    () =>
      Object.entries(
        tracks.reduce<Record<string, Track[]>>((groups, candidate) => {
          const venue = candidate.venue ?? "Other";
          groups[venue] = [...(groups[venue] ?? []), candidate];
          return groups;
        }, {}),
      ).sort(([left], [right]) => left.localeCompare(right)),
    [tracks],
  );

  return (
    <div className="panel setup-panel">
      <div className="panel-heading">
        <Gauge size={18} />
        <h2>Setup</h2>
      </div>

      <button className="course-card course-card-button" onClick={onOpenTrackDetails} type="button">
        <span>Course</span>
        <strong>{track.name}</strong>
        <div className="course-profile" aria-label={`${track.name} course diagram`}>
          {track.segments.map((segment) => (
            <i
              className={`${segment.kind} ${segment.slope ?? "flat"}`}
              key={`${segment.startMeters}-${segment.endMeters}`}
              style={{ width: `${((segment.endMeters - segment.startMeters) / track.distanceMeters) * 100}%` }}
              title={`${segment.kind}, ${segment.slope ?? "flat"}: ${segment.startMeters}-${segment.endMeters}m`}
            />
          ))}
        </div>
        {track.representativeRaces?.length ? (
          <small>{track.representativeRaces.map((race) => race.name).join(" / ")}</small>
        ) : null}
      </button>

      {selectedPreset ? (
        <section className="selected-preset" aria-label={`Selected ${selectedPreset.type}`}>
          <img
            alt={selectedPreset.imageAlt}
            key={selectedPreset.imageUrl}
            onError={(event) => { event.currentTarget.hidden = true; }}
            src={selectedPreset.imageUrl}
          />
          <div>
            <span>{selectedPreset.type}</span>
            <strong>{selectedPreset.name}</strong>
            <small>{selectedPreset.detail}</small>
          </div>
        </section>
      ) : null}

      <label className="field">
        <span>Course</span>
        <select value={trackId} onChange={(event) => onTrackChange(event.target.value)}>
          {trackGroups.map(([venue, venueTracks]) => (
            <optgroup key={venue} label={venue}>
              {venueTracks.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name.replace(`${venue} `, "")}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>

      <section className="preset-stubs" aria-labelledby="preset-stubs-heading">
        <div>
          <span id="preset-stubs-heading">Presets</span>
        </div>
        <div className="preset-stub-actions">
          <button className="preset-stub-button" onClick={onOpenRacePresets} type="button">
            <Route size={16} />
            Race Presets
          </button>
          <button className="preset-stub-button" onClick={onOpenChampionsMeetingPresets} type="button">
            <Medal size={16} />
            CM Presets
          </button>
        </div>
      </section>

      <div className="analysis-controls">
        <span>Analysis</span>
        <label className="field compact-field">
          <span>Runs</span>
          <select
            value={batchRunCount}
            onChange={(event) => onBatchRunCountChange(Number(event.target.value) as BatchRunCount)}
          >
            {batchRunCounts.map((count) => (
              <option key={count} value={count}>{count}</option>
            ))}
          </select>
        </label>
        <label className="field compact-field">
          <span>Tick interval</span>
          <select value={tickSeconds} onChange={(event) => onTickSecondsChange(Number(event.target.value))}>
            {tickRateOptions.map((option) => (
              <option key={option.label} value={option.value}>{option.label}</option>
            ))}
          </select>
          <small className="field-note">Finer ticks take longer.</small>
        </label>
        <button className="primary-button analysis-run-button" disabled={isSimulating || !canRun} onClick={() => void onRunAnalysis()} type="button">
          {isSimulating ? <LoaderCircle className="simulation-spinner" size={16} /> : <BarChart3 size={16} />}
          {isSimulating ? "Running…" : `Run ${batchRunCount} races`}
        </button>
        <small className="opponent-run-note" aria-live="polite">{canRun ? rosterSummary : "Add an Uma or enable auto-fill in Roster."}</small>
      </div>

      <div className="compact-grid three">
        <label className="field">
          <span>Ground</span>
          <select
            value={groundCondition}
            onChange={(event) => onGroundConditionChange(event.target.value as GroundCondition)}
          >
            {groundConditions.map((condition) => (
              <option key={condition} value={condition}>{condition}</option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Weather</span>
          <select value={weather} onChange={(event) => onWeatherChange(event.target.value as Weather)}>
            {weatherConditions.map((condition) => (
              <option key={condition} value={condition}>{condition}</option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Season</span>
          <select value={season} onChange={(event) => onSeasonChange(event.target.value as RaceSeason)}>
            {seasons.map((candidate) => (
              <option key={candidate} value={candidate}>
                {candidate === "cherryBlossom" ? "cherry blossom" : candidate}
              </option>
            ))}
          </select>
        </label>
      </div>

      <details className="replay-seed-control">
        <summary>Seed &amp; replay</summary>
        <p>Set the seed for analysis or replay.</p>
        <label className="field">
          <span>Seed</span>
          <div className="input-action-row">
            <input value={seed} onChange={(event) => onSeedChange(event.target.value)} />
            <button
              aria-label="Generate random seed"
              className="icon-button seed-button"
              onClick={onRandomizeSeed}
              title="Generate random seed"
              type="button"
            >
              <Dices size={16} />
            </button>
          </div>
        </label>
        <button className="ghost-button replay-seed-button" disabled={isSimulating || !canRun} onClick={() => void onRunReplay()} type="button">
          {isSimulating ? <LoaderCircle className="simulation-spinner" size={16} /> : <Play size={16} />}
          {isSimulating ? "Replaying…" : "Replay seed"}
        </button>
        {isSimulating ? <p className="simulation-progress" role="status">Simulating…</p> : null}
      </details>
    </div>
  );
}
