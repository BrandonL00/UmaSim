# Global skill release-filter audit (2026-12-26)

Status: **documentation and evidence only**, based on main commit
`4b406652f1b6312d22a31539e72f2e1df2a3806c`. No catalog, engine,
simulation behavior, or deployed site is changed by this audit.

## Finding

The legacy GameTora importer requires an English name plus `loc.en` (a
Global-specific override) on the skill or one of its linked tiers. That is
not equivalent to release availability. A skill can already be present on
Global while sharing its base conditions and effects with other servers.
Conversely an upcoming skill can already have localized data.

GameTora's own skills page defaults **Show Upcoming** to off and filters by
the skill record's `unreleased` list for the selected server. The JavaScript
served by the [public skills page](https://gametora.com/umamusume/skills)
contains that predicate in its
[public filter chunk](https://gametora.com/_next/static/chunks/9436-bc7426c8929d5641.js)
(search for `showUpcoming` and `unreleased`). The candidate release selector
for the English/Global catalog is therefore:

- A nonempty `name_en` exists.
- The optional `unreleased` list does not contain `en`.

Localization still controls which conditions and effects to use: prefer the
Global override when provided, otherwise use the common record. Release is
not the same as obtainability: event/NPC/story-only skills, negative skills,
and temporary effects require an independent acquisition and presentation
audit before being offered as normal purchases or optimizer candidates.

### Pinned inputs

- [GameTora manifest](https://gametora.com/data/manifests/umamusume.json):
  skill hash `da07981b`.
- [Exact public skill payload](https://gametora.com/data/umamusume/skills.da07981b.json),
  SHA-256 `da07981bb55d1ab1ef92270063144f7cb1d9a6b01543b9c10dca7e1753ffafc1`.
- Current normalized catalog:
  `src/data/generated/gametoraGlobalSkills.json` at the baseline commit above,
  whose own source metadata points to the same manifest hash.

| Count | Baseline/source rows |
|---|---:|
| Raw skill rows | 1,976 |
| Imported Global rows | 836 |
| Exact reproduction of legacy selector | 836 |
| Source-confirmed English Global rows | 900 |
| Candidate additions | 69 |
| Candidate removals (explicit upcoming Global) | 5 |
| Net change | +64 |

These are **root skill records** (not a count of inherited variants or
distinct supported mechanics). In particular, V4's previous 956-skill
coverage result was scoped to its imported snapshot plus inherited variants.
It does not establish coverage of the corrected 900-row release set.

## Independently captured skill evidence

The public [GlobalSim historical fixtures](https://github.com/daftuyda/GlobalSim/tree/e4dd353f369dbac0da5166e8525cc03e47518dd7)
contain 84 captured in-game race regression cases at the pinned commit
`e4dd353f369dbac0da5166e8525cc03e47518dd7`. They contain original runner
inputs and observed results, as explained in the source's
[Testing](https://github.com/daftuyda/GlobalSim/blob/e4dd353f369dbac0da5166e8525cc03e47518dd7/docs/TESTING.md)
and [Accuracy](https://github.com/daftuyda/GlobalSim/blob/e4dd353f369dbac0da5166e8525cc03e47518dd7/docs/ACCURACY.md)
documents. The fixtures are historical Global regression cases selected by
another project; they are not a random sample of current competition or a
universal accuracy oracle. This comparison uses the captured skill
**definitions** and equipment entries, not simulated predictions.

For all 965 equipped instances of 25 candidate additions, the independently
pinned GameTora records agree with the embedded historical definitions on
condition and precondition text, base duration, duration scaling mode,
cooldown, effect type and amount, magnitude scaling mode, target, and Wit
activation flag (using the source's implicit defaults). There were zero
mismatches over those compared fields. Every observed ID lacks an English
unreleased marker. Eight of these 25 IDs were already available to V4 through
the separate source-only Spirit fallback; 17 were entirely absent from V4.
Agreement on these definitions is evidence about metadata, **not** proof that
UmaSim executes their behavior correctly.

| Missing V4 capture ID | Skill | Equip instances | Condition and base effect |
|---|---|---:|---|
| 200071 | Chukyo Racecourse ◎ | 1 | `track_id==10007`; +60 stamina, permanent |
| 200072 | Chukyo Racecourse ○ | 3 | `track_id==10007`; +40 stamina, permanent |
| 200112 | Niigata Racecourse ○ | 2 | `track_id==10003`; +40 stamina, permanent |
| 200311 | G1 Averseness | 1 | `grade==100`; −40 speed, permanent |
| 200391 | Ramp Revulsion | 3 | `up_slope_random==1`; −2% HP, instant |
| 210061 | Radiant Star | 24 | `distance_rate_after_random==50`; +0.25 m/s target speed, +0.30 m/s² acceleration, +3.5% HP (1.2 s base); scale 10 |
| 210062 | Glittering Star | 15 | Same trigger; +0.05 m/s speed, +0.10 m/s² acceleration, +0.5% HP (1.2 s); scale 10 |
| 210071 | I Wanna Win with You | 253 | `distance_rate_after_random==50&order_rate<=65`; +0.35 m/s target speed, +0.20 m/s² acceleration (1.2 s); scale 12 |
| 210072 | On the Way to Our Dream | 54 | Same trigger; +0.15 m/s speed, +0.07 m/s² acceleration (1.2 s); scale 12 |
| 210081 | Past My Limits | 2 | `is_lastspurt==1&phase_random==3`; +0.35 m/s target speed (2.4 s); scale 13 |
| 210082 | Eyes on the Goal | 4 | Same trigger; +0.15 m/s target speed (2.4 s); scale 13 |
| 210091 | Racing Spirit: Speed | 28 | `phase_laterhalf_random==1`; +0.15 m/s target speed (2 s) |
| 210101 | Racing Spirit: Stamina | 47 | `phase_random==3&hp_per>=2&is_lastspurt==1`; +0.25 m/s target speed, −2% HP (3 s) |
| 210111 | Racing Spirit: Power | 20 | `phase==3&is_overtake==1&is_lastspurt==1`; +0.15 m/s target speed (4 s) |
| 210121 | Racing Spirit: Guts | 6 | `compete_fight_count>0`; +0.20 m/s² acceleration (1.2 s) |
| 210131 | Racing Spirit: Wit | 27 | `activate_count_later_half>=2`; +0.15 m/s target speed (2 s) |
| 210141 | Racing Spirit: Mood | 11 | `motivation>=4`; +40 stamina, guts and Wit, permanent; **Wit check applies** |

All timed skills retain their original distance-based duration scaling. The
source marks 200071, 200072, 200112 and 200311 as no-Wit-check; other listed
skills require a Wit roll, including the permanent Mood skill. Negative
effects must not be clamped to beneficial effects or silently dropped.

Observed Spirit IDs already covered by V4's source fallback: 210011 (78),
210012 (69), 210022 (38), 210031 (1), 210032 (107), 210042 (42),
210051 (62), 210052 (67). They remain separate from the recorded 17 absent
IDs.

An independent GameTora [Global 2026 mission history](https://gametora.com/umamusume/missions/history-2026)
requires I Wanna Win with You during July–August 2026;
[the Grand Concert guide](https://gametora.com/umamusume/our-grand-concert)
also documents acquisition of both tiers. Therefore these prominent omitted
skills are not confined to NPCs or an unreleased future server.

### Context-dependent scaling

The [GameTora public skill tooltip's factual scaling tables](https://gametora.com/_next/static/chunks/6766-932d3c2357f63041.js)
and [English descriptions](https://gametora.com/_next/static/chunks/4214-bf0ca6f0da84b3b7.js)
agree with the historical data's value-scale identifiers. The successive
thresholds apply to effect **magnitude only**, not base duration:

| Value scale | Input | ×0.8 | ×0.9 | ×1.0 | ×1.1 | ×1.2 |
|---|---|---:|---:|---:|---:|---:|
| 10 (210061/62) | Wins during Career | <6 | 6–13 | 14–17 | 18–24 | ≥25 |
| 12 (210071/72) | Fan count | <20,000 | 20,000–49,999 | 50,000–99,999 | 100,000–159,999 | ≥160,000 |
| 13 (210081/82) | Highest raw base stat | <600 | 600–799 | 800–999 | 1,000–1,099 | ≥1,100 |

Cross-checks: [Japanese mechanics research](https://umamusumeschool.com/skill_special_conditions/)
and [the highest-stat skill's published table](https://umastan.com/skills?open=210082).
The associated Japanese tables can also be found in
[general skill analysis](https://www.price-shopping.com/entry/post-18064/)
and [forward-style skill analysis](https://www.price-shopping.com/entry/post-18056/).
The value-scale field itself does not specify the tier boundaries; these public
reference tables supply them. The observed skill definitions confirm scale
identifiers, not the correctness of the engine's resulting multipliers.

| Scale | Equipped instances / distinct fixtures | Input min–max | Tier counts from ×0.8 to ×1.2 | Missing input |
|---|---:|---:|---|---:|
| 10 | 39 / 25 | 4–39 wins | 1, 2, 7, 4, 25 | 0 |
| 12 | 307 / 75 | 132,020–503,407 fans | 0, 0, 0, 3, 304 | 0 |
| 13 | 6 / 6 | 889–1,560 raw stat | 0, 0, 2, 0, 4 | 0 |

Input sufficiency by newly selected skill ID alone:

| Added IDs accepted | Eligible fixtures (of 84) |
|---|---:|
| Current normalized Global map only | 2 |
| Include existing V4 Spirit fallback | 6 |
| Include 11 straightforward absent IDs | 9 |
| Include six scaling-context absent IDs too | 84 |

The last column does **not** count successfully imported/runnable or validated
races. Career stat adjustment, team rank modifiers, Runaway handling, course
compatibility, historical version, gate ordering, skill behavior, and other
known input limitations still require separate checks. The three cases newly
unlocked by the straightforward IDs are themselves Career fixtures. The
specific fixtures should be treated as targeted regression evidence, not
representative samples.

## Full candidate release delta

The 69 source-selected additions are listed below by ID and the pinned
`name_en`. This is an inventory to audit, **not** a proposal to make every row
available for ordinary purchase, generated builds, or automatic planning.

| ID | English name |
|---|---|
| 200071 | Chukyo Racecourse ◎ |
| 200072 | Chukyo Racecourse ○ |
| 200073 | Chukyo Racecourse × |
| 200111 | Niigata Racecourse ◎ |
| 200112 | Niigata Racecourse ○ |
| 200113 | Niigata Racecourse × |
| 200311 | G1 Averseness |
| 200321 | Paddock Fright |
| 200391 | Ramp Revulsion |
| 200401 | Packphobia |
| 200411 | Defeatist |
| 200421 | Reckless |
| 202211 | Funabashi Racecourse ◎ |
| 202212 | Funabashi Racecourse ○ |
| 202213 | Funabashi Racecourse × |
| 202231 | Night Races ◎ |
| 202232 | Night Races ○ |
| 202233 | Night Races × |
| 202571 | Miracle for My Future |
| 210011 | Burning Spirit SPD |
| 210012 | Ignited Spirit SPD |
| 210021 | Burning Spirit STA |
| 210022 | Ignited Spirit STA |
| 210031 | Burning Spirit PWR |
| 210032 | Ignited Spirit PWR |
| 210041 | Burning Spirit GUTS |
| 210042 | Ignited Spirit GUTS |
| 210051 | Burning Spirit WIT |
| 210052 | Ignited Spirit WIT |
| 210061 | Radiant Star |
| 210062 | Glittering Star |
| 210071 | I Wanna Win with You |
| 210072 | On the Way to Our Dream |
| 210081 | Past My Limits |
| 210082 | Eyes on the Goal |
| 210091 | Racing Spirit: Speed |
| 210101 | Racing Spirit: Stamina |
| 210111 | Racing Spirit: Power |
| 210121 | Racing Spirit: Guts |
| 210131 | Racing Spirit: Wit |
| 210141 | Racing Spirit: Mood |
| 210261 | Wisdom of the Sun |
| 210262 | Sun's Blessing |
| 210271 | Wisdom of the Sea |
| 210272 | Sea's Blessing |
| 210281 | Wisdom of the Earth |
| 210282 | Earth's Blessing |
| 300011 | Unquenched Thirst |
| 300021 | Unchanging |
| 300031 | Towards the Scenery I Seek |
| 300041 | Creeping Anxiety |
| 300051 | Blatant Fear |
| 300071 | Show Me What Lies Beyond! |
| 300081 | Hoiya! Have a Good Run! |
| 300091 | As a Friend and Rival |
| 300101 | Cheers of a Fellow Dreamer |
| 300111 | Chin Up, Derby Umamusume! |
| 300121 | For the Team |
| 300131 | Ruler of Japan |
| 300141 | Indomitable |
| 1000011 | Carnival Bonus |
| 1000012 | Carnival Bonus |
| 1000013 | Carnival Bonus |
| 1100011 | Feelin' a Bit Silly |
| 1200011 | Medium Race Enthusiast |
| 1200021 | Long Race Enthusiast |
| 1200031 | Mile Race Enthusiast |
| 1200041 | Sprint Race Enthusiast |
| 1200051 | Dirt Race Enthusiast |

The five currently imported rows explicitly marked unreleased on Global by
the pinned source:

| ID | English name |
|---|---|
| 200184 | Summer Gust |
| 201043 | Crescent Gust |
| 201602 | Solid Preparation |
| 202651 | Part the Clouds |
| 202652 | Confident |

## Recommended V5 migration

1. Keep the V4 catalog, mechanics metadata, and replay engine immutable and
   selectable under their existing provenance. Do not refresh it in place;
   freeze data as necessary to maintain saved-race reproducibility.
2. Add the corrected release filter to a new versioned catalog/metadata
   pipeline. Pin source hashes and audit all 69 additions and five removals.
   The 25 observed IDs are a particularly strong initial allowlist. Retain
   historical IDs when loading prior-version replays. Label upcoming and
   source-only rows separately; do not conflate released with acquirable.
   In particular, audit story-only/restricted skills, Carnival Bonus and
   race Enthusiast special cases, explicitly negative/inapplicable skills,
   and story/NPC effects. Don't infer their availability for a build planner
   simply from an English record. Audit inheritance/prerequisite relations
   separately.
3. Add optional, nonnegative integer Career-win and fan-count fields to
   runner data/import/export, preserve in the actual race setup and logs.
   For older builds without these values, clearly flag a missing contextual
   input and do not silently use a guessed value, 0 or ×1. Exclude unknown
   scaled skills from confident recommendations until context is supplied.
   Scale 13 uses the highest **raw** attribute (before overcap adjustment,
   mood or passive modifiers), which is already available. Add exact tier
   boundary tests and checks of effect magnitudes and duration invariance.
4. Preserve proper activation checks, negative effects, condition semantics,
   and the raw data provenance. Audit other added effects before claiming
   complete coverage; especially ensure new scenario scaling, duration,
   target and learned-skill-count interactions are supported. This audit
   changes neither the game-data refresh workflow nor simulation formulas.
5. Rerun the captured-race diagnostic against V4/V5 with the same independent
   seed schedule, explicit accepted/skipped reasons and rank, time, margin,
   and activation metrics. If engine RNG is not the game's RNG, do not claim
   exact replay parity. Preserve held-out observations and report limits.
   Test recommendations against fixed, realistic fields; simulated
   improvement alone is not real-game validation.

## Reproduce (read-only)

From this revision of UmaSim, download and stream the pinned public source
into the new audit script. No generated files are modified.

```sh
curl -fsSL https://gametora.com/data/umamusume/skills.da07981b.json \
  | node scripts/audit-global-release-filter.mjs -
```

Alternatively supply an existing local copy of the exact raw JSON as the first
argument. The script checks the SHA-256 of the downloaded bytes and the
normalized snapshot's hash, reproduces the legacy selection, derives both sets
and prints the counts and full delta as JSON.

The optional second argument is a directory containing the external
`*.json.gz` captured fixtures. Use a separate pinned checkout of the public
repository for local comparison only:

```sh
git clone https://github.com/daftuyda/GlobalSim.git ../observed-reference-public
git -C ../observed-reference-public checkout e4dd353f369dbac0da5166e8525cc03e47518dd7
curl -fsSL https://gametora.com/data/umamusume/skills.da07981b.json \
  | node scripts/audit-global-release-filter.mjs - \
    ../observed-reference-public/tests/fixtures/accuracy
```

The report includes capture metadata mismatch counts, observed IDs and
occurrences, the ID-only fixture eligibility screen and scaling context
coverage. Neither the raw GameTora payload nor the GlobalSim fixtures are
vendored, shipped, or executed. [GlobalSim's notice](https://github.com/daftuyda/GlobalSim/blob/e4dd353f369dbac0da5166e8525cc03e47518dd7/NOTICE)
clarifies that the AGPL source license does not grant rights to third-party
game assets/data; this audit uses factual metadata comparisons without
copying engine code or redistributing those assets. The audit's comparisons
do not establish universal in-game accuracy of either simulator.
