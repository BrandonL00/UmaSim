# V4 movement audit (December 2026)

The V3 simulator is frozen. V4 fixes identifiable behaviors, not parameters
fit to win-rate expectations.

## Evidence and corrections

| Mechanic | V3 defect | V4 treatment |
|---|---|---|
| Full last spurt | Wit rolls used even when maximum speed was HP-feasible. | The max-speed plan starts immediately whenever projected HP cost through finish-minus-60m is affordable. Only inadequate-HP plans roll candidate selection. |
| Longitudinal velocity | Clamping each step down to its target eliminated gradual deceleration and carry-over; +24 start dash could restart during a traffic-induced slowdown. | Move toward target without crossing it, limit acceleration/deceleration by time step, apply start dash only once and the minimum-speed floor after dash. Current-speed effects can carry over at expiry. |
| Target modifiers | Position Keep multiplied skill velocity bonuses as well as base target. | Multiply base target by position-keep coefficient before adding velocity skills and other bonuses. |
| Front blocking | Multiplying a chaser's target by a gap modifier could permit a chaser through a slower physical blocker. | A separate hard cap derives from the closest blocker's actual speed times the gap modifier, while pre-existing traffic heuristics remain approximate. |
| Position Keep | Front Runner Speed Up and Position Overtake were absent; non-front modes did not exit on reaching sampled thresholds. | 1.04/1.05 front coefficients, documented leading/trailing conditions, Wit rolls, distance/condition exit and cooldown; non-front sampled exit thresholds; position-keep pacemaker reselects at section boundaries. Runaway position-keep logic distinguishes its strategy from regular fronts once Runaway effect is present. |
| Spot Struggle | Omitted, distorting both early front-runner target speed and HP budget. | Once-per-style snapshot-based competition using field 150m unlock, close same-style participants, Guts/aptitude duration and speed boost, distinct combined Rush/Spot HP multipliers, group cutoff at section 9 and separation exits. |

Sources: community reverse-engineering notes
[Game Mechanics](https://umamusu.wiki/Game:Mechanics), especially target speed,
minimum speed, deceleration, last spurt, blocking, position keeping;
[Global race-position-keep guide](https://uma.guide/guides/race-position-keep) and
[Global race phases](https://uma.guide/guides/race-phases).
Replay-derived corrections are reported by
[kachi-dev](https://github.com/kachi-dev/uma-race-simulator/blob/master/docs/race_mech_diffs.md)
and [torena-sim](https://github.com/jalbarrang/torena-sim/blob/main/docs/mechanics/README.md#spot-struggle).
These are independent community implementations and not directly verified
against a game replay in this audit. Their evidence disagrees in some finer
details with older parameter docs; V4 uses the documented and replay-reported
rules where possible, with coarse-tick approximations.

## Controlled tests

`src/tests/v4MovementAudit.test.ts`: sufficient HP never consumes Wit RNG;
insufficient HP still selects candidates; gradual deceleration; start-dash
speed cap; blocking cap; Front modes; non-front mode exits and cooldown; full
engine checks of short velocity boost carry-over, positive time gain for a
well-fueled solo runner in the fixture, and immediate full spurt. The last
checks are simulation invariants, not in-game comparisons.

`src/tests/v4SpotStruggle.test.ts`: same-style entry, separate Runaway
group, closest frontmost reference, group end, once-per-style, early exit,
natural duration, HP multipliers, and section-based pacemaker selection.

## Reproducible diagnostic

`node scripts/benchmark-v4-movement.mjs 30` runs two synthetic CM23 fields,
each with 30 seeds with/without Front Runner Corners ○, and five front-heavy
seeds at different tick resolutions. At movement-only branch (before stable
random stream and skill coverage work), sample results were:

| Field | Engine | Wins with / without skill | Mean time saved | HP at late | Mean lead at late |
|---|---|---:|---:|---:|---:|
| Mixed | V3 | 3/3 out of 30 each | 0.120 s | 1422 | 0.43 m |
| Mixed | V4 movement only | 29/30 | -0.049 s | 1375 | 3.26 m |
| Front-heavy | V3 | 8/8 | 0.076 s | 1450 | -5.52 m |
| Front-heavy | V4 movement only | 15/11 | 0.102 s | 1314 | -1.90 m |

The very large mixed-field win change is an engine-change diagnostic, not
evidence it matches the game's outcome probabilities. No race cutoff warnings.
The mixed-field sample remains negative for the skill even after these
movement fixes; it is not logically guaranteed to help every competitive
race (skill effects consume HP, change positioning and downstream triggers),
and old shared RNG still shifts unrelated states in this isolated benchmark.

At 0.5s vs 1/15s, mean absolute ace-time differences on five front-heavy
seeds: V3 0.514s, V4 movement-only 0.432s; same winner 4/5 both. At 0.1s:
0.670s and 0.092s respectively, with same winner 3/5 and 4/5.
True 15Hz took roughly 7× as long as 0.5s on this run; the current default
tick remains 0.5s pending careful performance/accuracy evaluation, and
random consumption was not yet isolated across resolutions.

## Limits

This still lacks a frame-exact matched Global replay corpus. Numeric downhill
and uphill grades, modern exact pacemaker/traffic/lane state, racecourse stat
thresholds, rush style override, Pace Up EX, course distance corrections and
precise delayed-spurt distance are not considered fully reproduced. Spot
Struggle participant selection and exits are evaluated at coarse simulation
ticks. Other behavior work in V4 may change the benchmark; rerun it rather
than interpreting these numbers as ground truth.

## Diagnostic isolation before integration

With keyed RNG and all movement fixes, 19 of 20 mixed-field seeds won
(mean 95.837s). For diagnostics only, temporarily toggling all six groups of
movement changes off together (keeping keyed RNG, fixed starting speed,
and additive target modifiers) yielded 7/20 wins, 97.170s. One-at-a-time
enablement from that disabled configuration gave:

| Only this group enabled | Wins | Mean finish time |
|---|---:|---:|
| Max-spurt guarantee | 5/20 | 97.174 s |
| Front positioning modes | 17/20 | 96.581 s |
| Non-front modes/pacemaker | 12/20 | 97.137 s |
| Spot Struggle | 7/20 | 97.170 s |
| Physical blocker speed cap | 20/20 | 97.099 s |
| Gradual velocity integration | 11/20 | 96.322 s |

Enabling a physical front blocker cap mostly slowed the competitors, rather
than the relatively unblocked single front ace. Front modes also materially
improved this stronger synthetic front's lead. This exposed a pre-existing
lane escape unit mismatch: generic resistance (a fraction up to 0.5) was
subtracted from a lane speed typically ~0.03 course-widths/s. A nearby side
runner routinely caused the target lane velocity to go to zero despite an
open direction. V4 now scales lateral velocity fractionally and checks
inner/outer blocking separately. The chosen escape target persists for
1.5 seconds after the front blocker clears; boxed-in detection means a
front blocker plus both sides. Detailed candidate-lane scoring still
remains approximate.

Front-heavy field with every fix on won 7/20 vs 9/20 all disabled; mean
place 2.15 vs 3.3, time 96.005s vs 97.663s, HP at late 1315 vs 1434.
Spot Struggle alone in reverse isolation was inert in the single-front
field as expected, while disabling it in the front-heavy field raised
late HP by about 65. These diagnostics are before the lane escape follow-up
and before the wider skill coverage merge. The large mixed-field swing is
not treated as calibrated; it justifies fixing the lane path rather than
inventing a desired win-rate target.

### Remove default double-counted longitudinal congestion

The same post-escape-fix synthetic CM23 fields were tested on 15 seeds with
the physical front-block cap retained or disabled, and the legacy generic
speed/acceleration reductions retained or neutralized. The latter affected
opponents for far longer (30–34s average per opponent) than actual measured
cap binding (~4.5–4.8s). With both on, the stronger sole front won every seed.

| Field | Generic longitudinal penalty | Physical cap | Ace wins | Ace mean time | Opponent mean time |
|---|---|---|---:|---:|---:|
| Mixed | old | on | 15/15 | 95.739 s | 96.572 s |
| Mixed | neutralized | on | 9/15 | 95.609 s | 95.941 s |
| Mixed | neutralized | off | 0/15 | 95.541 s | 95.731 s |
| Front-heavy | old | on | 5/15 | 96.107 s | 96.693 s |
| Front-heavy | neutralized | on | 3/15 | 95.727 s | 95.946 s |

The documented blocking formulas describe a front blocker cap on physical
speed, scaled by distance, and lateral restriction by side blocking; there
is no evidence of the old independent 1% front, 4% side, 8% boxed reductions
to every runner's target plus additional generic acceleration penalties.
V4 defaults neutralize these longitudinal heuristics while retaining the
physical cap, directional lane constraints, fractional lane resistance
and explicit experimental tuning overrides. These are mechanistic
corrections, not a fit to a preferred win percentage.

V4 also corrects the late-speed distance aptitude table (S/A/B/C/D/E/F/G = 1.05/1/.9/.8/.6/.4/.2/.1 applied to the Speed contribution) and style aptitude for race-mechanic Wit, not skill-activation Wit, using the [Global stat reference](https://uma.guide/guides/stats). Fixed-lane and source-target effects still use coarse ticks; exact same-frame ordering is not reproduced.
