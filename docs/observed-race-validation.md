# Observed race validation: evidence before optimization

A deterministic regression suite shows that an implementation behaves as intended,
not that the game behaves the same way. This tool compares the actual UmaSim
engine with **independent recorded game observations**. It deliberately does not
claim that skill catalog coverage, synthetic matches, or another simulator's
output establish game accuracy.

## Contribute a corpus

Keep raw observations outside the repository unless their redistribution is
authorized. Store only game outcomes actually observed; don't fill in missing
stats/skills from a guide, generated opponents, predicted outcomes, or default
moods. `npm run validate:observed` reads a JSON document with the versioned schema
in [observedRaces.ts](../src/validation/observedRaces.ts):

- Root: `schemaVersion: 1`, `kind: "observed-game-races"`, `fixtures: [...]`.
- Every fixture has a unique `id`, a `split` of `calibration` or `holdout`, and
  provenance: `kind` (game-room-record, game-replay, manual-game-log), accessible
  `sourceUrl`, `sourceDescription`, `region: "global"`, `event`,
  `observedOn` (YYYY-MM-DD), `clientVersion` (explicit null if unpublished),
  and `selectionNotes`. If the capture date is unknown, explicit null plus
  `publishedOn` and `sourceRevision` are required instead. No evidence is
  automatically authenticated by the schema.
- `setup` is an ordinary RaceSetup without a seed or tick, including exact
  `trackId`, `grade`, `season`, `groundCondition`, `weather`,
  `teams` (empty for independent races) and **all** `runners`.
  Each entrant has a unique ID, known character card and its actual owner
  unique/level, all five stats, all ten aptitudes, strategy, mood, every
  equipped catalog skill ID, observed gate block and popularity rank,
  and team ID where applicable. Unknown skills fail validation rather than
  being silently omitted.
- Each `observations` row has a distinct `sourceRecordId` and `placements`
  with a `runnerId` and integer `place` for each entrant. Include raw
  `finishTimeSeconds` for all entrants if published, or `winnerTimeSeconds`
  alone if only the winner time is known. Do not fabricate times from place.
  Include `activatedSkills: [{ runnerId, skillId }, ...]` only if a complete
  activation log is available. List a runner/skill pair once if it activated;
  omission otherwise means unknown, not zero.
- Use one fixture per field and conditions, with multiple observation rows
  only for exactly repeated fields. A changed mood, gate, popularity, build,
  team, or weather means a new fixture. Deduplicate captures, use calibration
  data to refine parameters, then reserve separate holdout fields not seen
  during design or tuning. Tied/incomplete placements are not supported yet.

Run:

```sh
npm run validate:observed -- /path/to/observations.json \
  --samples=100 --split=holdout --seed=baseline --out=/path/to/report.json
```

No nonexistent default dataset is implied: an empty corpus, missing selected
split, malformed inputs, unresolved IDs, or unfinished simulations fail rather
than yielding a successful validation result. Reports bind the corpus SHA-256,
engine and tick, sample count, and predetermined seed namespace. The game RNG
is not reproduced by UmaSim: never reuse the actual race seed to imply
equivalence or search for a seed that matches the observation.

For every runner the report includes:
- observed and simulated win proportions with 95% Wilson intervals and
  denominators; the rank distribution and absolute difference in average place;
- raw finish time / gap-to-winner summaries (sample count, mean, sample
  standard deviation, observed range, signed and absolute mean errors);
- per-skill activation rates for genuinely complete activation logs only;
- separate winner multiclass Brier score and log loss against the actual
  winner, with finite-simulation half-event smoothing and equal-odds baselines.

Intervals assume independent Bernoulli trials. Related or selected replays may
not meet that assumption. Timing errors compare simulated means, not exact
individual outcomes. Mean absolute errors and rank-distribution total variation
are especially noisy for a single observed race. Lower Brier/log loss is better.
The actual engine still uses approximate movement, geometry and randomized
starting lanes; a recorded gate block does not force the exact starting lane.
A historical capture may also use different skill data or game code. Do not
advertise exact game win rates from these comparisons.

## First public capture audit (December 2026)

External source: [GlobalSim v78, pinned commit e4dd353](https://github.com/daftuyda/GlobalSim/tree/e4dd353f369dbac0da5166e8525cc03e47518dd7).
Its [fixture docs](https://github.com/daftuyda/GlobalSim/blob/e4dd353f369dbac0da5166e8525cc03e47518dd7/docs/TESTING.md#captured-race-regression-fixtures)
identify 84 compressed captures with official observed results/frames. Its
[accuracy documentation](https://github.com/daftuyda/GlobalSim/blob/e4dd353f369dbac0da5166e8525cc03e47518dd7/docs/ACCURACY.md)
describes the limits and separate private corpora. We do **not** run its engine,
copy its source, rely on its claimed parity score as our own, or redistribute
its game-data tables/capture blobs. Our adapter reads a pinned checkout in place
and verifies each capture's Git blob hash.

The public source is intentionally selected to expose difficult mechanic
regressions, not representative ranked CM lobbies. Per-capture date, exact
client version, mode/event, and seven non-race-relevant aptitude ranks are not
published. The adapter uses only observed course/strategy aptitudes, marks
other slots as unobserved placeholders (not consulted by this engine in the
selected race), infers gate block from gate index and ordinary post grouping,
and reports that randomized exact starting lanes cannot match. Horse owner
identity must resolve uniquely from the captured character and unique skill.
The source contains historical skill tables; current UmaSim rules may differ.
Career single-mode bonuses and unmappable course/card/entry data are excluded.

Run the offline audit, then the explicit compatibility-limited diagnostic:

```sh
git clone https://github.com/daftuyda/GlobalSim /path/to/reference
git -C /path/to/reference checkout e4dd353f369dbac0da5166e8525cc03e47518dd7
node scripts/audit-observed-globalsim.mjs /path/to/reference --engines=v3,v4 \
  --out=/path/to/availability-audit.json
node scripts/audit-observed-globalsim.mjs /path/to/reference --diagnostic \
  --field-size=9 --samples=8 --engines=v3,v4 --out=/path/to/comparison.json
```

Without `--diagnostic`, missing V4 skill IDs make a capture ineligible; with
it, unavailable skills are explicitly counted and omitted from the simulated
inputs, not stripped from evidence. Activation rates compare retained
equipped IDs only and can still be affected by omitted skills. This is an
initial compatibility diagnostic, **not strict complete-input validation**.
Both modes preserve unknown source metadata as unknown, and produce a report
separate from the strict observed-corpus CLI.

### Input availability audit

| Coverage over 84 captures (17,431 equipped skill instances) | V3 | V4 |
|---|---:|---:|
| Captures with at least one unavailable equipped skill ID | 82 | 78 |
| Unavailable equipped skill instances | 965 | 501 |
| Distinct unavailable IDs | 25 | 17 |

Of six captures with all IDs available to V4, three have a known track,
non-career mode and uniquely resolvable owner:

- `pacemaker-restoration-after-selection-window`
- `pacemaker-restoration-at-section-boundary-1000`
- `pacemaker-restoration-at-section-boundary-1200`

`new-activation-on-final-bonus-tick-1400` has an unavailable course. Two
`pacemaker-restores-nearest-forward-runner-career-{a,b}` are career-mode
races lacking uniquely resolvable owner/level information. Across all 84 there
are 20 captures with non-skill exclusions (12 unavailable courses/capacity, 8
owner identity/level, 5 career mode; counts overlap).

The omitted skills are a concrete catalog/data gap, not merely randomness.
Cross-checks against the pinned
[GameTora raw skill data](https://gametora.com/data/umamusume/skills.da07981b.json)
found 17 additional IDs absent from V4. Notably fan-scaled scenario skills
210071/210072 account for 307 of the missing instances; there are also
career-win/max-stat scales, Racing Spirit variants, several course passives
and negative skills. Their underlying data exists with null localization,
so the importer's release/localization filter does not establish that they
never appear in real races. Career wins and fan counts occur in source inputs
but aren't currently UmaSim build fields. Those dependencies require explicit
model support and source-only handling, not invented values. Some known skill
IDs may still have incomplete engine behavior, especially in V3.

### Compatibility-limited baseline: 36 observed fields

Scope was fixed before outcome comparisons: every nine-runner non-career
capture with known course, valid entrant inputs and uniquely resolvable card
owner (36/40 nine-runner records, excluding four unavailable courses). No
results were used to select cases. All 36 completed in both engines,
eight independent predetermined seeds per field/engine (288 simulated races
each), 36 actual recorded results and 324 actual runner placements. V3 could
map 5,390/5,642 equipped skill instances and V4 5,499/5,642; the rest were
explicitly omitted. These samples have unknown capture versions, raw crossing
times rather than UI rounded times, and a single observed result per field.

| Metric (lower is better) | V3 | V4 |
|---|---:|---:|
| Winner mean finish-time absolute error | 1.510s | 0.496s |
| Runner mean finish-time absolute error | 1.939s | 0.611s |
| Runner mean gap-to-winner absolute error | 0.677s | 0.422s |
| Mean absolute placement error (places) | 1.630 | 1.502 |
| Winner Brier score (uniform odds baseline 0.889) | 0.765 | 0.759 |
| Winner log loss (uniform odds baseline 2.197) | 1.712 | 1.759 |
| Mean absolute win-rate error | 15.43 pp | 15.28 pp |

Winner time error improved in 36/36 fields and average placement error in
21/36. Winner log loss worsened slightly; one recorded result and eight
simulated results per field are too noisy for exact win-rate calibration.
V4's signed mean winner time error is +0.283s (recorded race faster on
average), but worst fields still miss by 3.684s
(`front-block-retains-close-boundary`) and 2.158s
(`spurt-normal-cost-rounding-rejects-plan`). We should investigate traffic
and spurt behavior together with missing skills and historical definitions
before tuning. The diagnostic supports improvement over V3 on finish timing,
not universal accuracy or an exact winner forecast.

### Supplemental skill-map-complete captures

The three eligible nine-runner captures with no absent V4 skill IDs were
also evaluated at 50 independent seeds apiece (150 runs). Winner-time MAE was
0.235s, runner-time MAE 0.152s, gap MAE 0.234s and place MAE 1.407. Winner
Brier was 0.961 (uniform 0.889), while log loss was 1.892 (uniform 2.197).
Three observed outcomes cannot establish calibration, and exact start-grid
and historical patch inputs remain unresolved despite complete skill IDs.

`node scripts/audit-observed-globalsim.mjs ../observed-reference-public --field-size=9 --engines=v4 --samples=50`

## Independent empirical plausibility checks

`node scripts/benchmark-historical-mechanics.mjs` compares historical JP
experiments with the actual V4 skill-roll, rush-scheduling functions and
late-start initialization flag, using normal/A aptitude and no modifiers
where exact source inputs are absent. It is separate evidence from Global
captures, not proof of current Global parity.

| Study / source | Cohorts / observed trials | Mean absolute rate error | Within cohort Wilson 95% intervals |
|---|---:|---:|---:|
| [GameWith Focus, normal mood/A](https://gamewith.jp/uma-musume/article/show/289802) (2021) | 13 / 1,300 | 2.65 pp | 13/13 |
| [GameWith late start](https://gamewith.jp/uma-musume/article/show/288739) (2021) | 11 / 550 | 1.14 pp | 11/11 |
| [Game8 late start](https://game8.jp/umamusume/449808) (2025 update) | 4 / 1,200 | 1.04 pp | 4/4 |
| [GameWith rush](https://gamewith.jp/uma-musume/article/show/288739) (2021) | 11 / 550 | 1.00 pp | 11/11 |
| [Kamigame rush](https://kamigame.jp/umamusume/page/146421040858324682.html) (2024 update) | 6 / 300 | 3.99 pp | 6/6 |
| [Kamigame skill rate](https://kamigame.jp/umamusume/page/146421040858324682.html) (2024 update) | 3 / 150 | 4.17 pp | 3/3 |

The V4 actual initialization probe recorded 3,265/16,384 late starts
(19.93%; 95% Wilson interval 19.32–20.55%). Each source cohort and its
observed count is retained in the script, not replaced by a fitted prediction.
Cohorts have uncertain independence; rush scheduling versus actual activation
can differ and some sources omit full conditions. These six studies are
plausibility checks and reveal no immediate reason to rewrite these particular
probability formulas. They do not measure race ordering or skill interactions.

## Next concrete evidence goals

1. Add source-only observed skill coverage plus explicit fan/career-win inputs
   and known skill scaling, keep those skills out of released selectable data
   unless release evidence exists; obtain exact captured starting gate support.
2. Compare v4 and future changes against frozen compatible captures and a
   separately held-out, representative Global Room or CM sample. Evaluate
   more seeds at high precision and report missing inputs and failures rather
   than selecting successful outcomes.
3. Collect repeated races for the same known builds and field. Compare skill
   timing/activation, finish-time distributions, win rates and fatigue/traffic
   trajectories; source aggregate studies can be plausibility references, not
   substitutes for input-complete samples.
4. Build optimization should expose uncertainty, use fixed opponent fields,
   and avoid recommending an apparent winner whose estimated difference is
   within simulation noise or known model gaps.
