/** An exact (conservative) marginal Clopper-Pearson binomial interval.
 * Invert the binomial CDF with bisection; sum terms in log space to avoid
 * underflow near zero/one, even when every observed pair agrees.
 */
function binomialCdf(k: number, n: number, probability: number): number {
  if (k < 0) return 0;
  if (k >= n || probability === 0) return 1;
  if (probability === 1) return 0;
  const logP = Math.log(probability);
  const logQ = Math.log1p(-probability);
  let logCombination = 0;
  let cdf = 0;
  for (let i = 0; i <= k; i++) {
    cdf += Math.exp(logCombination + i * logP + (n - i) * logQ);
    logCombination += Math.log(n - i) - Math.log(i + 1);
  }
  return Math.min(1, cdf);
}

function invertCdf(k: number, n: number, target: number): number {
  let lo = 0;
  let hi = 1;
  for (let step = 0; step < 44; step++) {
    const mid = (lo + hi) / 2;
    if (binomialCdf(k, n, mid) > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function binomialInterval(count: number, n: number, alpha: number): [number, number] {
  return [
    count === 0 ? 0 : invertCdf(count - 1, n, 1 - alpha / 2),
    count === n ? 1 : invertCdf(count, n, alpha / 2),
  ];
}

/** Paired win-rate difference = P(win only with skill) - P(win only without).
 * Simultaneous 97.5% exact marginal intervals give a conservative >=95%
 * interval on the difference by the union bound (no independence between
 * the two discordant counts is assumed). It does not quantify engine bias
 * or population/field variation, and is per skill, not across a whole ranking.
 */
export function pairedWinInterval(gained: number, lost: number, n: number): [number, number] {
  if (!Number.isInteger(n) || n < 1 || !Number.isInteger(gained) || !Number.isInteger(lost) || gained < 0 || lost < 0 || gained + lost > n) {
    throw new Error("Invalid discordant pair counts.");
  }
  const [gainLow, gainHigh] = binomialInterval(gained, n, 0.025);
  const [lossLow, lossHigh] = binomialInterval(lost, n, 0.025);
  return [Math.max(-100, (gainLow - lossHigh) * 100), Math.min(100, (gainHigh - lossLow) * 100)];
}

export function winEvidence(interval: [number, number]): "benefit" | "harm" | "uncertain" {
  return interval[0] > 0 ? "benefit" : interval[1] < 0 ? "harm" : "uncertain";
}
