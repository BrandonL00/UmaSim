# V4 engine audit

## Scope and evidence standard

V1–V3 are frozen. V4 is an independent experimental engine version; changes
to its mechanics are justified by traceable source data, reproducible
regressions and controlled comparisons. A passing internal test is not proof
of game accuracy. Synthetic opponent fields are not a measured CM matchmaking
population. A full in-game replay or controlled observations remain necessary
for empirical calibration.

## Reproducing the skill-impact defect

Run:

```sh
node scripts/benchmark-skill-rng.mjs 100 v3,v4
```

The script holds the V3-generated synthetic nine-entrant CM23 field constant
across engine versions. Its three fields contain the same White Kitasan build.
It removes only its active Front Runner Corners ○ skill, using the same exact
runner IDs, conditions and seed list. Reported finish times are raw engine time.

V3 used shared sequential randomness: generating one skill's trigger profile
consumed draws before sampling other skills and starting speed, and the race
used a shared stream across runners and event types. Therefore even removing
an inactive skill could change another event's random sample.

On field A, seed `cm23-front-a::analysis-15` failed Front Runner Corners'
Wit activation check, yet V3 changed its first-tick distance from 7.36m to
7.35m and finish from ninth (98.55s) to fifth (98.06s) after ablation. That is
a reproducible counterfactual implementation defect, not evidence about the
skill in the game.

### Isolated RNG-change comparison (before other V4 mechanics changes)

| Field | V3: first 50 pairs | V3: 100 pairs | V4 RNG-only: first 50 | V4 RNG-only: 100 |
|---|---:|---:|---:|---:|
| A | +10 pp | +11 pp | +4 pp | +6 pp |
| B | -4 pp | +1 pp | 0 pp | +5 pp |
| C | -10 pp | +2 pp | +4 pp | +5 pp |

Across 300 pairs per engine, V3 changed placements/times in **22 of 22** cases
where the corner skill did not activate; RNG-isolated V4 changed **0 of 26**.
The isolated implementation tests also require identical trajectories before
activation, unrelated skill profiles and Wit rolls on addition/removal, and
unchanged trajectories for an impossible-to-trigger fixture.

V4 keys random draws by runner, event, and (as appropriate) skill, alternative,
section, tick or decision ordinal. Thus the same semantic event sees the same
draw. Race state still responds to an activated skill, so another skill may
become eligible/ineligible, HP usage may change, or a rival may overtake.
These are simulated interactions, not proof of a real-game effect. One
activated-loss example in RNG-only V4 lost access to a positional acceleration
skill; another ran faster but a rival also improved. Never impose a positive
win-rate delta by force.

## Impact estimates and uncertainty

The paired win-rate difference is (wins only with skill - wins only without
skill) / pair count. For each discordant outcome count, invert the binomial
CDF for a 97.5% Clopper–Pearson interval. Subtract the simultaneous marginal
bounds using a union bound for a conservative per-skill 95% interval. An
interval including zero is shown as **uncertain**. Even zero observed flips
do not imply a zero-width interval. The interval describes sampling uncertainty
under pseudorandom seeds for one fixed field. It is not a statement about game
parity, matchmaking, alternative fields, or simultaneous ranking confidence.

Active ranks are resolved before ablation; removing a higher rank doesn't
restore an inactive lower rank. Owner uniques can be removed for an analytical
counterfactual. The app retains no altered saved build. Partial skills measure
only their implemented branches; unknown and unsupported skills are listed
rather than ranked at zero.

## Coverage accounting

Run `node scripts/audit-v4-coverage.mjs` for the complete report. The December
21 Global catalog has 836 records; repeated inherited variants are deduped by
skill ID, giving 956 distinct effective IDs including 120 inherited variants.
V3: 893 complete interpreter implementations, 12 partial, 51 unsupported.
Complete interpreter coverage means the imported groups and effects have code
paths, not that the simulated mechanisms are verified against the game.
V4 now interprets all 956 imported IDs (no parser-level partial or unsupported
records). Ten additional shared source-only Burning/Ignited Spirit variants
are modeled when explicitly equipped, but are not counted as Global-released
and use a provenance warning. Unknown names remain unmodeled.

Supplemental V4 metadata is derived from the exact pinned GameTora raw skill
and track URLs, separate from legacy normalized catalogs. The transactional
Global refresh validates and stages it with the ordinary data. Missing or
unmatched metadata must not be silently interpreted as verified support.

## External validation next step

[Kachi's independent simulator](https://github.com/kachi-dev/uma-race-simulator)
reports validation against 1,838 in-game replays; the corpus and reported
accuracy have not been independently reproduced here. Its
[mechanics comparison notes](https://github.com/kachi-dev/uma-race-simulator/blob/master/docs/race_mech_diffs.md)
are a useful research lead, not proof that UmaSim matches those results.

## Final integrated comparison

Independent QA reran the same three fixed synthetic fields with the combined
movement, skill-coverage, aptitude, RNG and passive-stat changes (300 paired
races, 600 actual simulations). Results:

| Field | Wins with / without | Delta | Mean raw seconds saved | Conservative 95% paired range | Misses with changed race |
|---|---:|---:|---:|---:|---:|
| A | 77 / 75 | +2 pp | +0.0198 | -8.04 to +11.80 pp | 0/10 |
| B | 81 / 82 | -1 pp | +0.0390 | -12.26 to +10.37 pp | 0/9 |
| C | 83 / 79 | +4 pp | +0.0325 | -9.25 to +16.87 pp | 0/7 |

All three estimates are statistically inconclusive for win rate; all three
show positive average time savings. The negative field B point estimate is
not evidence of a harmful skill. The combined descriptive difference is
+1.67 pp (241/300 vs 236/300 wins) and ~0.0304 raw seconds saved; the sample is
a fixed synthetic mixture, not a representative Global lobby distribution.
**No nonactivated Front Runner Corners pair changed placements or finish times
(0/26), compared with V3's 22/22.** This establishes correction of the specific
RNG leakage in these controlled scenarios, not general game parity.
The complete V4 benchmark took approximately 152 s for 600 nine-runner
simulations in Node on the test computer; real mobile latency will vary.

An additional QA pass found that some sourced WIT-gated pre-race stat skills
were previously pre-applied even if their activation roll failed, and that
random-lot passive stamina effects could be applied too late to initialize HP.
V4 now constructs per-skill random profiles and activation checks before
pre-applying stat effects. The test suite verifies failed activation produces
identical race trajectories, and successful stat effects are applied exactly
once before initial HP.
