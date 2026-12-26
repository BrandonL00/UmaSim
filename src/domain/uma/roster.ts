/** Generated race entrants are temporary; they never occupy a saved-build slot. */
export function isTemporaryOpponentId(id: string): boolean {
  return id.startsWith("generated-opponent-") || id.startsWith("field-filler-");
}

/** Keep manually chosen entrants ahead of temporary fillers when reducing capacity. */
export function trimRoster(ids: readonly string[], capacity: number): string[] {
  const keep = new Set([...ids.filter(id => !isTemporaryOpponentId(id)), ...ids.filter(isTemporaryOpponentId)].slice(0, Math.max(0, capacity)));
  return ids.filter(id => keep.has(id));
}

/** Add personal builds, replacing temporary opponents before declining a full field. */
export function addPersonalRunners(ids: readonly string[], incoming: readonly string[], capacity: number): string[] {
  const result = trimRoster(ids, capacity);
  for (const id of incoming) {
    if (result.includes(id)) continue;
    if (result.length >= capacity) {
      let replaceIndex = result.length - 1;
      while (replaceIndex >= 0 && !isTemporaryOpponentId(result[replaceIndex])) replaceIndex--;
      if (replaceIndex < 0) break;
      result.splice(replaceIndex, 1);
    }
    result.push(id);
  }
  return result;
}
