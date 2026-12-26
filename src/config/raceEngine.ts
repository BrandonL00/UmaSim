/** Available immutable simulator implementations. */
export const raceEngineIds = ["v1", "v2", "v3", "v4"] as const;
export type RaceEngineId = (typeof raceEngineIds)[number];

/** Default for normal app use when no test override is supplied. */
export const defaultRaceEngineId: RaceEngineId = "v4";

function isRaceEngineId(value: string | undefined | null): value is RaceEngineId {
  return typeof value === "string" && (raceEngineIds as readonly string[]).includes(value);
}

/**
 * Browser testers can select an immutable engine with `?engine=v1`.
 * Local replay/CLI runs can use `VITE_RACE_ENGINE=v1`. Invalid values fall
 * back to the normal default so production links remain safe.
 */
export function resolveRaceEngineId(): RaceEngineId {
  const queryEngine = typeof window === "undefined"
    ? undefined
    : new URLSearchParams(window.location.search).get("engine");
  const environmentEngine = import.meta.env.VITE_RACE_ENGINE;

  if (isRaceEngineId(queryEngine)) return queryEngine;
  if (isRaceEngineId(environmentEngine)) return environmentEngine;
  return defaultRaceEngineId;
}

/** Resolved once at startup and saved in race provenance. */
export const configuredRaceEngineId = resolveRaceEngineId();
