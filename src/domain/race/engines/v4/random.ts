export function createSeededRandom(seed: string): () => number {
  let state = 2166136261;

  for (let index = 0; index < seed.length; index += 1) {
    state ^= seed.charCodeAt(index);
    state = Math.imul(state, 16777619);
  }

  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
/** V3 race-engine snapshot. */


/**
 * A semantic random stream independent of other event draws. Encode the
 * complete key (rather than concatenate delimiters) to avoid ambiguous
 * runner IDs and user-supplied seeds. The seeded PRNG's output mixer also
 * disperses nearby identifiers better than using the raw FNV hash as a roll.
 */
export type RandomKey = string | number;
export function createKeyedRandom(seed: string, ...key: RandomKey[]): () => number {
  return createSeededRandom(JSON.stringify([seed, ...key]));
}

export function keyedRandom(seed: string, ...key: RandomKey[]): number {
  return createKeyedRandom(seed, ...key)();
}
