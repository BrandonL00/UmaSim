# Generated opponents

A generated opponent is a temporary race entrant, not a build belonging to the user's
Uma Library. Generation uses the released character and skill catalog, the current
course and race conditions, a roster seed, and an explicit strength setting. Race
simulation receives ordinary, materialized runner builds; no race-engine formulas,
activation rules, or odds are changed.

## Three alternatives

| Setting | Approach | Appropriate use |
|---|---|---|
| Standard (default) | Fixed guide-informed training profile, varied course-appropriate builds and tactics | Compare your builds against an unchanged benchmark instead of automatic handicapping |
| Strong | Higher training quality and a larger skill budget, with a higher chance of S distance | Stress-test against an illustrative stronger field |
| Matched | Blend median individual stats with course targets and tune generated stats against pilot race finish times | Compare lower-powered or experimental builds in a more comparable field; not historical or ranked matchmaking |

The old template approach gave randomly chosen character cards an identical
800/800/800/600/600 stat line, their default aptitudes and style, and two innate skills.
It did not account for course suitability. An all-optimal field is not a neutral
baseline either: the current simulator is imperfect, and optimizing opponents
directly against it would overfit engine limitations. A fully manual expected-stat
or archetype editor may be useful later, but it adds friction for routine testing.
Independent standard/strong fields and an optional matched field give distinct,
reproducible comparisons without imposing an extra configuration screen.

Matched only references personal entrants with at least C surface and distance
aptitude and valid displayed stats. The initial stat target blends 65% median
per-stat values and 35% scaled course targets. Initial overall scaling is
clamped to 0.25–1.25, and active skill count to 0–20. This allows low-stat,
skill-light builds to encounter similarly modest opponents.

Before filling, the simulator runs eight deterministic pilot races per round
(up to four rounds), using the selected course, conditions, entry overrides,
teams and actual race engine. It adjusts only the newly generated opponents'
displayed stats within era caps, aiming for a spread of average finish times
around the median personal entrant. Six additional independent races check the
chosen field without tuning it further. Pilot and check seeds are separate
from batch and replay seeds; pilots use at least a 0.5-second tick for speed.
Matching may be limited by achievable training stats or engine behavior. With
no eligible personal entrant, it falls back to Standard.

The field is fixed for the actual batch, replay and skill-impact analysis.
With auto-fill enabled, changing personal entrants, course, conditions or
declared field size rematches generated opponents on the next run. Changing only
the batch seed or run count does not. Disable auto-fill or choose Standard or
Strong for a controlled benchmark. Standard and Strong do not read player stats
or run pilots. Existing card identities may alter generated picks to minimize
duplicate cards. There is no forced win rate, and no adjustment based on
completed race results.

## Calibration and bounds

The stat profiles are explicit synthetic heuristics for Global's Grand Masters era,
not data fitted to an observed CM lobby population. Public guide examples:
- [GameTora Grand Masters](https://gametora.com/umamusume/grand-masters): displayed
  base caps 1500 Speed, 1400 Stamina, 1500 Power, 1300 Guts, 1300 Wit.
- [CM23 Pisces Cup guide (Uma Guide)](https://uma.guide/guides/cm23-guide) and
  [CM23 guide (UmaCarat)](https://umacarat.wiki/guides/pvp/cm-23): high-end 2000m
  figures around 1500 Speed, 700–850 Stamina depending on recovery, 1150–1200+
  Power, 600+ Guts, 1150–1200 Wit.
- [CM24 long-course guide (UmaCarat)](https://umacarat.wiki/guides/pvp/cm-24):
  3200m needs materially more stamina (around 1100 plus a gold recovery).
  [CM21 sprint guide](https://umacarat.wiki/guides/pvp/cm-21) and
  [CM22 dirt-mile guide](https://umacarat.wiki/guides/pvp/cm-22) illustrate the
  shorter-course allocation trade-off; those previous-era speed caps are **not**
  used for this generator.

The standard center before variance and style-specific adjustments at 2000m is
1400/820/1150/800/1050. Strong uses 1480/870/1260/1000/1200. Stamina increases with
distance, while shorter races emphasize power and guts. Pace/front and dirt
entries receive modest context-specific allocations. Correlated quality variation
and opposing stat trade-offs provide varied, cap-bounded displayed stat blocks.
These cap and target constants should be reviewed when a new Global training
scenario changes practical builds. Strong does not imply statistically optimized
or an official Group A opponent.

The generator prefers native A-grade cards, permits achievable modest red-factor
inheritance upgrades, and samples A/S race distance. Surface and chosen running
style are A or better. Available card choices are diversified; repeated card IDs
are allowed only once eligible unused cards run out (narrow dirt courses). The
style distribution is heuristic and prefers front/pace for sprint/mile/medium
and late/end somewhat more on long. These are weights, not evidence of real
population percentages. Card choices never depend on private screenshot data.

## Skills

Every generated selected skill must be in the current released catalog and
have at least one compatible, supported condition/effect branch. Selection avoids
negative and debuff skills, contradictory course, style, weather, ground and
season conditions, missing course geometry, and many complex prerequisites the
generator cannot establish. The owner unique is always the character's actual
unique, which may itself have engine modeling limitations. Up to two compatible
inherited uniques may be selected, excluding the owner's duplicate inherited
version. Ordinary skill availability is approximate because the catalog does not
contain complete support-card/deck sources. Gold skills are restricted to known
sources; evolved skills are omitted because evolution acquisition conditions are
not established. Prerequisites are added, superseded tiers only activate once,
and costs count the whole prerequisite chain once. The approximate skill-point
budget (3000 standard, 3900 strong; variable matched) is not a training-deck/SP
simulation or a guarantee of learnability in one career. Active visible target
counts are up to 13 and 17. Skills are prioritized for sensible early/late
acceleration opportunities, velocity, appropriate healing and greens. For
[Ashen Miracle] Oguri Cap, the generator reserves three recovery skills,
including Triple 7s, to support Festive Miracle's trigger; successful or optimal
activation is still not guaranteed.

## Verification

Run `npm test -- --run src/tests/generatedOpponents.test.ts` for deterministic,
stat/cap, source/skill, aptitude and actual race-integration checks. Then
`node scripts/benchmark-generated-opponents.mjs 30` gives a reproducible
engine-model comparison against the old filler profiles for synthetic CM23
guide-level and older sample player builds, plus full-field generation across
all catalog tracks. The script holds each generated field fixed for the race
batch. These results test the generator and actual engine entry point, not game
accuracy. Real distribution calibration would require independent game lobby
samples stratified by course, date, group and player population; current private
screenshot training examples and public room submissions are not representative
samples of that population.

Initial experiment results (fixed seed, 30 races in each row, v3 engine,
CM23 Nakayama 2000m Turf):

| Opponent mode | Guide-level synthetic ace wins | Older sample pace wins | Mean active opponent skills (guide-level case) |
|---|---:|---:|---:|
| Legacy filler | 30/30 | 8/30 | 2 |
| Standard | 9/30 | 0/30 | 13 |
| Strong | 1/30 | 0/30 | 17 |
| Matched | 11/30 | 1/30 | 12 |

The new fields all had 8/8 entrants at A/S surface, distance and style, versus
6/8 in the seeded legacy field. Matched gave the old sample ace a lower-stats,
5-active-skill field while Standard and Strong stayed at their independent
targets. Matched's result is **not** a promise of equal or higher win rates:
course aptitude, tactics, skill selection, and engine dynamics still matter.
The modes construct different seeded rosters, so finite-sample win rates are
not a point estimate of strength or an ordering guarantee. All 78/78 current
catalog courses produced full-capacity fields. The eight-opponent generation
step took 13–68ms in the local Node benchmark; mobile latency was not measured
by this script.

### Performance-matched benchmark (v4)

`node scripts/benchmark-matched-opponents.mjs 30 --legacy` compares the previous
generator (commit 73ebf0c) with the revised initial field and the calibrated
field, using 30 independent held-out race seeds per field, eight synthetic
lineups across medium, sprint, long and dirt. Lower mean absolute difference in
opponent average finish time relative to the median personal entrant is better.
These are simulator results, not in-game validation or promised win rates.

| Lineup | Previous gap (s) | Calibrated gap (s) |
|---|---:|---:|
| Medium guide pace | 0.319 | 0.188 |
| Medium guide front | 0.154 | 0.148 |
| Medium older pace | 0.195 | 0.180 |
| Medium low-stat pace | 2.175 | 0.503 |
| Medium mixed | 0.186 | 0.195 |
| Sprint | 0.239 | 0.140 |
| Long | 0.369 | 0.347 |
| Dirt | 0.110 | 0.226 |
| Mean across lineups | 0.468 | 0.241 |

Six of eight fields improved on this metric; the weak build went from last in
all 30 races to average place 3.2 of nine. The strong pace build moved from
average place 2.8 to 4.3. Mixed and dirt gaps increased, reflecting sampling
noise and nonlinear race interactions; matching is approximate. The smaller
pilot budget is a tradeoff for browser usability.
