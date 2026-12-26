# CM opponent profiles

The **CM profile** option in the race roster is an independent, seed-based field
generator, not ranked matchmaking. Standard, Strong and Matched retain their
existing behavior. CM profile does not read personal stats, run calibration races,
select opponents based on a desired win rate or assign opponents to invented
alliances. It fills ordinary temporary runner builds. Reroll changes the field;
a batch races the same concrete entrants. CM profile can contain the same outfit
more than once because opposing CM teams can bring the same character.

## Evidence and applicability

| Profile | Evidence | When used |
| --- | --- | --- |
| CM22 room sample | [Mihono Studios November 9–15 Global rooms](https://mihonostudios.com/reports/cm22-room-matches): 6,197 practice races, 55,773 appearances, 7,841 different trained Umas | Explicit Global CM22 preset and exact Tokyo 1600 m dirt, winter, snowy, soft conditions |
| CM23 guide estimate | [MooMooCows Pisces guide](https://neouniver.se/moomoocows/guides/cm23-satsukisho), partially supported outfit popularity from [UmaGrid/uma.moe](https://umagrid.gg/cm/23/) | Explicit Global CM23 preset and exact Nakayama turf 2000 m, spring, sunny, firm conditions |
| CM24 guide estimate | [MooMooCows Aries guide](https://neouniver.se/moomoocows/guides/cm24-tennosho-spring) | Kyoto turf 3200 m, absent an explicitly different CM; not an observed sample |
| Course guide estimate | [GameTora Grandmasters](https://gametora.com/umamusume/grand-masters) base caps and general distance training targets | Other tracks, custom conditions and unsupported presets |

Mihono Studios recorded rooms set up for the CM, not a random sample of the Global
ranked tournament. Counts are appearances, not unique players. A repeated team
receives more weight. The modeled CM22 profile samples role/style frequencies and
stat bands from that report; it does not reuse individual player records.
42,585 appearances were aces and 13,188 debuffers. Aces' published stat ranges
provide marginal histograms; the under/over end bands are assigned modeled
finite ranges. The shared-quantile mixture introduces synthetic stat correlation
while keeping the published marginal probabilities. Runaway stamina gets an
extra allowance. Some outfits have explicit reported style-specific appearance
counts; missing outfits remain in the sampling pool. Debuffer stats, card mix,
skill counts and acquisition are modeled, not measured. CM22's recorded
Grand Concert-era base caps differ from Grandmasters; observed above-cap bands
can include inherited cap increases. The generated upper ranges intentionally
stop at base + 96 points (or earlier for low-priority stats); these are plausible
generation bounds, not claims of the game's absolute limits.

CM23's guide targets 1500 speed, 1200 power, 800 guts, 1200 wit and 700–800 stamina
by strategy. CM24 targets 1500 speed, 1100 power/guts/wit, 1100–1300 stamina.
Sampled guide builds include correlated variation and trade-offs. The CM23 source
reports 22,756 players' teams from room collection reused for simulated races;
its subset of outfit counts informs soft character priors, not a complete
observed strategy/style frequency table. Its simulated win rates are not used.
CM24 and generic strategy and debuffer weights are heuristics, not measured.
All guide profiles use Grandmasters base caps (1500 speed, 1400 stamina, 1500
power, 1300 guts and Wit). The actual game permits inherited cap increases;
[GameTora's scenario list](https://gametora.com/umamusume/scenarios) lists the
hard caps separately. These recommendations aren't an exact training-deck
simulator.

## Skills and roles

- Aces use course-compatible cards, plausible red-factor upgrades to A/S, a
  budget and skills from the current released catalog; source-known gold skills
  only, and prerequisites and circle rank costs are preserved. Evolution
  acquisition and complete support-card learnability are not modeled.
- Debuffers often intentionally retain poor distance/surface aptitudes and lower
  competitor stats with high Wit. Their builds receive several actual compatible
  debuff skills (not a synthetic penalty), a few support skills and no invented
  alliance. Opponent-style/race-state conditions may or may not trigger.
- Runaways use the actual Runaway skill (202051) only with its known native-source
  cards, a course-fit Front strategy, release cutoff and available engine
  support. The skill consumes a skill slot and SP budget.
- CM22/CM23 restrict outfit releases to the profile cutoff; skill release dates
  are not fully recoverable from the current catalog, so historical skill lists
  are a current-source approximation. Explicitly incompatible distance skills
  are excluded even where an external report appears to have recorded conflicting
  labels. No claim of skill-activation or race-result calibration is made.

A user can change a personal runner, switch generator, reroll, or use the
alternative Standard/Strong/Matched modes. The generated role label is shown
in the temporary field only; no generated build is saved to the Uma Library.

## Reproducibility and testing

Run `npm test -- --run src/tests/opponentProfiles.test.ts src/tests/generatedOpponents.test.ts`.
The suite checks profile/context gating, independent seeded generation, 10,000
stat samples, 120 complete synthetic fields (1,080 builds), role and stat
frequencies, release/source constraints, skill prereqs, native Runaway
eligibility, and actual v4 race smoke across dirt, medium and long courses.

Run `node scripts/benchmark-cm-profiles.mjs 1000` for a larger deterministic
1,000-room, 9,000-build comparison of generated features against observed CM22
aggregate role/style/aptitude/stat-band distributions. The benchmark does not
use race outcomes or perform any optimization against winner identities.

Initial benchmark (1,000 seeded fields, 9,000 generated builds): debuffer share
23.29% vs observed 23.65%. For the four ace strategy categories (Runaway folded
into Front), the largest frequency difference was 0.47 percentage points; for
debuffers it was 0.85 points. Ordinary ace marginal stat-band frequencies
differed by at most 1.02 points. The generated Mile S and Dirt S shares were
53.95% and 14.31% vs observed 59.17% and 16.17%; those differ partly because
the generator conservatively constrains aptitude inheritance costs. These
descriptive estimates are not tests of real-game finishing outcomes.
