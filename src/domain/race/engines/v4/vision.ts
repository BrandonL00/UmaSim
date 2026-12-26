import type { RuntimeRunner } from "./engineState";

export const horseLaneWidth = 1 / 18;

/** Community reverse-engineered cone: 20m base, constant maximum width;
 * lane coordinates are fractions of course width in this engine. */
export function visionDistanceMeters(runner: RuntimeRunner, second = Number.NEGATIVE_INFINITY) {
  return Math.max(0.1, 20 + runner.passiveVisibility +
    runner.activeEffects.filter(effect => effect.expiresAt > second)
      .reduce((sum, effect) => sum + (effect.visibility ?? 0), 0));
}

export function isVisibleAhead(observer: RuntimeRunner, target: RuntimeRunner, second = Number.NEGATIVE_INFINITY) {
  const gap = target.distanceMeters - observer.distanceMeters;
  const range = visionDistanceMeters(observer, second);
  if (gap < 0 || gap > range || target === observer) return false;
  const laneLimit = ((gap / range) * 11.5 + 2) / 2 * horseLaneWidth;
  return Math.abs(target.spatial.lane - observer.spatial.lane) <= laneLimit;
}
