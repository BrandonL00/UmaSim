# UmaSim

UmaSim is a planned web app for Umamusume: Pretty Derby tools, starting with a race simulator. The first goal is not to make a pretty shell around loose formulas, but to build a modular simulation core that can later support related tools like gacha simulation, guides, tier lists, race planning, build comparisons, and event calculators.

This project is fan-made and is not affiliated with Cygames or Umamusume: Pretty Derby.

## Product Vision

UmaSim should eventually feel like a trainer workbench:

- Simulate a race with selected track, conditions, runners, stats, aptitudes, strategies, and skills.
- Explain why the result happened instead of only showing placements.
- Let users compare builds, race plans, and skill packages.
- Keep data and simulation logic reusable so future modules can share the same source of truth.

The first release should prioritize correctness, transparency, and iteration speed over visual spectacle.

See [IMPLEMENTATION.md](./IMPLEMENTATION.md) for the working build plan.

## Quick Start

Requirements:

- Node.js 20.19 or newer
- npm, pnpm, or another Node package manager

Install dependencies and start the local app:

```bash
npm install
npm run dev
```

If you use pnpm:

```bash
pnpm install
pnpm dev
```

Run checks:

```bash
npm test
npm run build
```

## Local race debugging

To log every simulated race to the browser DevTools console while running the
development server, create a local `.env.local` file containing:

```text
VITE_RACE_DEBUG=true
```

Restart `npm run dev` after changing the variable. Batch analysis logs the
setup, every full per-seed `RaceResult` (including timeline and skill debug
data), and the final aggregate; a single replay logs its setup and result.
Those entries are visible in DevTools and are also appended automatically to
`race-logs/debug/race-debug.ndjson` while Vite's development server is
running. The switch and local write endpoint are ignored in production builds.

### Replaying a recorded batch

Run the latest completed debug batch through the current local engine:

```bash
npm run replay:debug
```

The command reconstructs the exact logged setup, imported builds, base seed,
and run count, then prints a recorded-versus-current result table. Select a
specific one-based completed batch with `npm run replay:debug -- --batch 4`,
or a session with `--session <id>`. Add `--write` to save the full comparison
under `race-logs/replays/` (ignored by Git).

Use controlled mutations to investigate the recorded field without editing the
saved setup. Runner references can be an exact build name or runner ID:

```bash
# Skill ablation
npm run replay:debug -- --without-skill "Air Groove Build:gt-201601"

# Stat sweep
npm run replay:debug -- --set-stat "Taiki Shuttle Build2:wit:600"

# Stat/position baseline for one build
npm run replay:debug -- --clear-skills "Air Groove Build"

# Remove build and character differences to test engine variance and positioning
npm run replay:debug -- --equal-field
```

Each replay includes a Wit/skill audit and average race position at 3, 10, 20,
40, and 60 seconds so a result can be traced to an early, middle, or late-race
separation rather than only its final win rate.

### Experimental engine tuning profiles

For calibration work only, a replay can apply a JSON profile without changing
normal app behavior:

```bash
npm run replay:debug -- --tuning .agents/traffic-half.profile.json
```

Profiles may tune stat contribution, phase/style pacing, traffic penalties, and
global skill speed/current-speed/acceleration effects. They are hypotheses, not
game settings: keep each profile narrowly scoped, save it with the experiment,
and compare it against a known baseline.

## Deployment

UmaSim currently builds as a static Vite app, so it can be hosted on Cloudflare Pages, Netlify, Vercel, GitHub Pages, or any static file host.

Recommended static-host settings:

```text
Build command: npm run build
Output directory: dist
Node version: 20.19 or newer
Environment variables: none required
```

The app stores local Uma library data and latest race logs in the browser. Exported race logs can be placed in [race-logs](./race-logs/README.md) when you want a workspace copy.

## Initial Scope: Race Simulator

The race simulator should answer questions like:

- How does this Uma perform on this course under these conditions?
- Which stat, aptitude, strategy, or skill change matters most?
- When do skills activate, and how do they alter speed, acceleration, stamina, recovery, positioning, or lane behavior?
- How stable is the result across many runs with randomness?

The first version can be deterministic or near-deterministic while the model is still being validated. Monte Carlo race batches can come after the single-race timeline is trustworthy.

## Data Model

The simulator needs several distinct data families. These should be stored separately from UI code and loaded through typed adapters.

### Track Data

Track/course data should include:

- Track id and display name.
- Surface: turf or dirt.
- Distance in meters.
- Distance category: sprint, mile, medium, long.
- Direction and layout details when available.
- Weather and ground condition modifiers.
- Course segments: straights, corners, final corner, final straight, uphill/downhill, slope grade if available.
- Phase boundaries: early, middle, late, last spurt.
- Lane/positioning metadata if we model blocking and passing.

Prior-art repos commonly treat course data as static JSON or database-backed records. This project should start with importable JSON fixtures, then move toward a database-backed catalog once import/update scripts exist.

### Uma / Runner Data

Runner data should include:

- Character id and display name.
- Base stats for a trained runner: speed, stamina, power, guts, wit.
- Aptitudes/proficiencies:
  - Surface: turf, dirt.
  - Distance: sprint, mile, medium, long.
  - Strategy: front runner, pace chaser, late surger, end closer.
- Mood/condition.
- Chosen strategy.
- Equipped skills.
- Optional metadata for future modules: rarity, costume/version, unique skill, growth rates, goals, support-card context.

For simulation, we should distinguish long-lived runner configuration from in-race runner state. A trained Uma is an input; an in-race runner has current speed, target speed, stamina budget, phase, lane, active effects, cooldowns, and race position.

### Skill Data

Skill data should include:

- Skill id, localized names, rarity, group id, icon id, base cost.
- One or more activation alternatives.
- Conditions and preconditions.
- Duration.
- Effects, each with type, target, and modifier.
- Tags for filtering: surface, distance, strategy, phase/location, recovery, speed, acceleration, debuff, unique, inherited.

The model should allow skills to be interpreted by the simulator instead of hard-coded into UI components. Some skills may need custom effect handlers, but the default path should be data-driven.

## Simulation Model

The simulation engine should be isolated from the web UI. It should accept a complete race setup and return a timeline plus summary.

Core concepts:

- Race setup: course, conditions, runners, seed/randomness settings.
- Race phases: early, middle, late, last spurt.
- Runner stats: raw stats, mood-adjusted stats, track-adjusted stats.
- Aptitude modifiers: distance, surface, and strategy.
- Strategy coefficients by race phase.
- Base speed, target speed, minimum speed, acceleration, stamina consumption, and recovery.
- Skill system: activation checks, active effects, effect stacking, expiration.
- Positioning: strategy-based placement, passing, blocking, lane movement, and final placement.
- Result explanation: major speed changes, stamina exhaustion, skill activations, and decisive moments.

First engine output should be simple and inspectable:

```ts
type RaceResult = {
  seed: string;
  placements: Placement[];
  runners: RunnerSummary[];
  timeline: RaceTick[];
  skillEvents: SkillEvent[];
  warnings: SimulationWarning[];
};
```

## Proposed Architecture

The repo should be organized around feature modules and shared domain packages:

```text
src/
  app/                  # Routing, app shell, providers
  features/
    race-sim/            # Race simulator pages and controls
    skills/              # Skill browser/search, later shared by race sim
    guides/              # Future guide/tier list content
    gacha/               # Future gacha simulator
  domain/
    race/                # Pure simulation engine
    data/                # Shared data types, loaders, validation schemas
    uma/                 # Runner/character models
    skills/              # Skill models and effect interpreter
  data/
    fixtures/            # Small checked-in seed data
    generated/           # Generated data, if legally usable
  scripts/
    import-data/          # Data extraction/import/update tooling
    validate-data/        # Schema and consistency checks
  tests/
    race/                 # Engine tests and golden scenarios
```

The simulation core should be usable from tests, scripts, and the web app without depending on React or browser APIs.

## Recommended Stack

Recommended starting point:

- TypeScript for shared types and simulation logic.
- Vite + React for a fast web UI.
- Zod or Valibot for runtime validation of imported data.
- Vitest for deterministic engine tests.
- Playwright later for end-to-end UI checks.
- JSON fixtures first; SQLite or a generated static database once the data surface grows.

This keeps the first implementation lightweight while leaving room for richer data tooling.

## Prior Art / Research Notes

Useful references found during initial planning:

- `kira0x1/kira-uma`: TypeScript/Vite app with `src/data` JSON files for courses and skills, a `src/db` layer, and skill types shaped around alternatives, conditions, durations, effects, and metadata.
- `AZLik/racesim`: Small Python WIP that separates `track.py`, `racer.py`, and `const.py`, with concepts for stats, mood, ground condition, aptitudes, strategy, race phases, acceleration, and phase coefficients.
- Other public race-sim repos exist but appear smaller or less structured at first glance.

We should use these as architectural inspiration only. Avoid copying implementation details directly unless licensing and attribution are clear.

## Data Questions To Resolve

## Data Snapshot And Engine Versioning

The app displays the newest bundled Global data snapshot in its header. This is
the GameTora retrieval timestamp, not a verified Umamusume client build number:
the current source data does not expose an authoritative Global game-version tag.

Each generated GameTora dataset records its server, retrieval time, source
manifest hash, and (for new imports) importer revision. A saved race also records
the engine ID and data snapshot used to create it. Race behavior is frozen under
`src/domain/race/engines/vN/`; `src/config/raceEngine.ts` selects the default
engine for new simulations. A future behavior change must start by
copying the previous engine into a new versioned folder rather than modifying an
existing engine, so historical replays remain reproducible. Git tags/releases
can map those engine IDs to published app builds, but they are not required for
the engine or data provenance itself.

The current default is `v4`. Browser testing can select a version with
`?engine=v1`; local replay/CLI runs can set `VITE_RACE_ENGINE=v1`. V2 applies the documented in-race post-1200 stat
conversion before mood for all five displayed build stats. V3 additionally isolates
the phase-aware target-speed, acceleration, Start Dash, and deceleration audit;
`v1`, `v2` and `v3` remain frozen. V4 isolates random draws by runner and semantic event, with separate skill trigger profiles, so a skill that cannot activate no longer moves unrelated random draws. See [the V4 audit](docs/v4-engine-audit.md) for the implementation evidence and its limits.

To check for Global catalog changes or refresh the bundled data:

```bash
npm run refresh:global -- --check
npm run refresh:global
npm test
npm run build
```

The check is read-only (exit 0: unchanged, 1: changes found, 2: check failed).
The refresh stages and validates the GameTora character, skill, and track
imports before replacing any files; a fetch or validation failure leaves the
checkout alone. Timestamp-only differences are ignored. Review the generated
diff before committing. The separate UmaPyoi character metadata import is not
part of this command.

The December 21, 2026 snapshot contains 120 Global character cards, 836 Global
skills, and Global Champions Meetings through CM23 (Pisces Cup). The existing
historical course geometry remains the source snapshot. A catalog refresh is
not a game-mechanics update. V3, for example, cannot apply the continued
placement condition of Sunny Breeze. V4 adds supplemental numeric skill and course
metadata separately, so the earlier engine implementations still use their original
inputs. Changes to mechanics require evidence and regression tests before claiming parity.

Before implementing high-confidence race results, we need to answer:

- What is the best legally safe source for game data?
- Which data can be checked into this repo, and which should be generated locally by users?
- How closely do we want to match the game formulas versus provide a transparent approximation?
- Which region/version is the first data target: global English, Japanese, or both?
- How do we handle localization for names, skill text, and conditions?
- How do we validate simulator output against known race behavior?

## Milestones

### Milestone 0: Project Foundation

- Choose web stack and initialize the app.
- Add linting, formatting, and tests.
- Create core domain folders.
- Add a tiny hand-written fixture set: a few tracks, runners, and skills.

### Milestone 1: Deterministic Single-Runner Timeline

- Parse a race setup.
- Compute adjusted stats from mood, surface, distance, strategy, and track condition.
- Simulate one runner over a course timeline.
- Output speed, target speed, stamina, and phase changes per tick.

### Milestone 2: Multi-Runner Race

- Simulate multiple runners.
- Add strategy-based positioning.
- Produce placements and summary explanations.
- Add deterministic seeded randomness.

### Milestone 3: Skill Engine

- Load skill data.
- Evaluate activation conditions.
- Apply timed effects.
- Show skill event logs in the UI.

### Milestone 4: Validation And Tuning

- Add golden tests for known scenarios.
- Compare output against community formulas and observed race behavior.
- Add warnings when a setup depends on unimplemented mechanics.

### Milestone 5: Usable Web App

- Build race setup UI.
- Add track, runner, and skill selectors.
- Render race timeline charts.
- Add result explanations and build comparison.

## Accuracy Roadmap

The long-term goal is not just a plausible race toy, but a simulator that approaches real in-game behavior closely enough to be trusted for build comparison and race planning. That means treating the race engine as its own product surface.

### Accuracy Priorities

1. Model race state more completely.
2. Interpret imported skill data more faithfully.
3. Validate behavior against known game outcomes and community research.

### Phase 1: Formal Engine State

Expand the in-race model beyond simple speed, stamina, and order. The engine should explicitly track:

- lane and lateral movement state
- blocked states and crowding
- nearby runner relationships
- overtake events and short-term order history
- trigger anchors for corners, straights, and phase randoms
- start quality, temptation/composure, and other hidden race flags
- race metadata such as season, post number, popularity, and track-specific conditions when relevant
- per-run counters and skill activation history

### Phase 2: Engine Subsystems

Split the current simulator into clear subsystems so new mechanics have a stable home:

- positioning
- pathing and lane choice
- movement and stamina
- race event/state tracking
- skill evaluation and effect application

This refactor should happen before we add too many more special cases.

### Phase 3: Condition Expression Coverage

The imported global skill data already exposes a much richer condition language than the current engine supports. We should:

- inventory all condition tokens in the global data set
- classify each token as supported, metadata-only, requires new runtime state, or unknown
- move to a token resolver table with focused tests
- implement exact semantics for trigger-anchor conditions such as random phase/corner/straight activation windows

### Phase 4: Missing Effect Families

The current engine handles stat bonuses, speed, acceleration, and recovery. To approach game accuracy, it must also support the missing effect families that influence:

- navigation and lane handling
- debuffs and pressure/intimidation
- field-of-view or awareness style mechanics
- repeatable and cooldown-based activations

### Phase 5: Unique Skill Fidelity

Unique skills need separate treatment from inherited versions. The simulator should correctly model:

- owner unique vs inherited unique behavior
- unique skill level scaling
- evolved/alternate unique variants when present in imported data

### Phase 6: Determinism And Replay

If a seed is provided, the sim should replay exactly. Random rolls should be structured and stable so engine changes do not silently alter behavior.

### Phase 7: Validation Harness

Accuracy needs measurement. We should build a validation suite with benchmark scenarios covering:

- standard pace/front/late/end builds
- representative track archetypes
- known unique-skill cases
- crowded-lane and blocked-runner scenarios
- skills with special trigger anchors

The output should let us compare activation timing, activation rate, finish ordering, stamina trends, and speed profiles.

For independent game observations, use [observed-race validation](docs/observed-race-validation.md). The separate observed-data CLI reports stochastic placement, timing, and activation discrepancies; synthetic regression tests are not game-parity evidence.

### Near-Term Implementation Order

The first serious accuracy pass should happen in this order:

1. Define a richer `EngineState`
2. Refactor the simulator into subsystems
3. Add lane/pathing state
4. Implement navigation-related condition tokens and effects
5. Add repeatable trigger infrastructure
6. Implement debuff/pressure effects
7. Add unique skill level scaling
8. Build validation fixtures and regression tests

### Current Known Limits

Right now the simulator is strongest at straightforward speed, acceleration, recovery, and simple position/phase checks. It is still weak anywhere the real game depends on lane movement, navigation, hidden race flags, repeated activation windows, or unique-skill scaling.

## Open Design Direction

The UI should feel like a dense but friendly strategy tool: fast selectors, readable stat tables, clear timelines, and direct comparison views. It should not start as a marketing page. The first screen should be the simulator or a compact dashboard leading directly into it.

## References

- [kira0x1/kira-uma](https://github.com/kira0x1/kira-uma)
- [AZLik/racesim](https://github.com/AZLik/racesim)
- [Lorenzoludke/Umamusume-Race-Simulator](https://github.com/Lorenzoludke/Umamusume-Race-Simulator)
- [Uma Musume: Pretty Derby overview](https://en.wikipedia.org/wiki/Umamusume%3A_Pretty_Derby)
- [PC Gamer build guide](https://www.pcgamer.com/games/sim/umamusume-build-strategy/)

### Race opponents

The roster starts empty. **My Umas** and the Uma Library show only saved
builds; generated opponents are temporary race entrants, collapsed by default
under **Generated opponents**. Adding a saved or newly imported Uma to a
full race replaces a generated opponent first, never another personal entrant.
Choose the field size in Roster (CM presets start at nine entrants).

By default, open slots are filled when running a race. Turn off **Auto-fill
open slots on run** to run only the entered builds. **Fill opponents** previews
a complete field, **Reroll opponents** replaces the generated portion, and
**Clear opponents** removes it. Course, conditions and strength changes clear
the generated portion so the next fill is appropriate to the new setup.

- **Standard:** fixed, course-aware competitive estimates, independent of the
  user's build stats.
- **Strong:** higher-end synthetic builds, intended as a stress test.
- **Matched:** uses personal builds' individual stats and skill counts, then
  calibrates temporary opponents against separate pilot races. With no suitable
  personal builds, falls back to Standard. Matching does not force equal odds.
- **CM profile:** builds and debuffers informed by the selected cup. CM22 uses
  published community room-match aggregates; other courses use labeled guide
  estimates. See [CM opponent profiles](docs/cm-opponent-profiles.md).

A batch uses one materialized field for every race. Use the same field and
simulation seed to compare builds; reroll to test a different set of opponents.
Race logs store the actual entrants, so loading a saved run does not regenerate
them. The generator is heuristic, not a prediction of the real matchmaking
population or a proof of optimal builds. See [opponent calibration](docs/generated-opponents.md)
for assumptions and limitations.

### Screenshot import

Open **Roster → Add Uma → Screenshot** (or use **Add Uma** in the Uma
Library). Manual entry, JSON import, and screenshot import are separate
methods in the same Add Uma flow. Select one or more English Global
Umamusume Details screenshots of the same build. For a long skill list, capture
the top (including the owner unique level), then scroll down with overlapping
rows until the bottom. Up to eight PNG, JPEG or WebP images are supported (12 MB
and 24 MP each, 48 MP combined).

The importer uses the repeated card/stat header to check that the images are the
same build, combines detected skill tiles into a stitched preview, and recognizes
each tile in a browser-local worker. The trained aptitude classifier uses visual
glyph features instead of relying on OCR to distinguish colored grades. OCR
reads localized stats and card names; a second calibrated radial-occupancy glyph
model distinguishes single and double circle skill ranks. The skill matcher uses
the Global catalog and a separately documented scenario-name vocabulary. It retries unread tiles with a contrast-preserving OCR pass and retains exact verified unmapped names.
The first scan loads the worker, WASM core and English model from the app itself.
Images stay in the browser; no server or API key is required.

Review the compact build summary. Open Details if any required fields need
correction, or open Skills to review detections and unmatched entries. Enter a
build name, choose the intended race style (not visible on the details screen),
and select **Save Uma**. Skill review is optional, but coverage and uncertain
recognition warnings remain visible. A confirmed skill without a catalog ID
is retained as an unmapped name, not a simulated effect.

Coverage detection describes which scroll regions are captured, not whether
every skill was decoded. If screenshots lack verified overlap, the top or the
bottom, or if text is unreadable, the importer warns instead of guaranteeing
completeness. Screens from a different build are rejected.

#### Aptitude model training

The lightweight trained classifier is stored as weights and aggregate centroids
in `src/features/race-sim/import/aptitudeModel.json` (no training screenshots).
It was fitted locally on screenshot grade crops. For future retraining, provide a
private JSON array with one record per build group, including a stable
`groupKey` shared by duplicate screenshots of a build, an `id`, local image paths
in `images`, and visually checked grades in `labels.aptitudes.surface`,
`labels.aptitudes.distance`, and `labels.aptitudes.strategy`. Use Python with
NumPy, Pillow and scikit-learn:

```bash
python scripts/train-aptitudes-augmented.py /path/to/private-manifest.json /tmp/aptitudeModel.json
```

For the skill-rank model, supply a private JSONL of visually verified ring
crops using the format documented by `scripts/train-rank-model.py`:

```bash
python scripts/train-rank-model.py /path/to/private-rank-crops.jsonl
```

The trainer prints fitted thresholds and grouped cross-validation counts; use
only the thresholds in `src/features/race-sim/import/ringModel.ts`. The soft-rank
fallback has a separate trainer, `scripts/train-soft-rank-model.py`; its
crop inputs are also kept private and grouped by original build.

Never commit screenshots or per-build labels. Validate on separate builds,
not another scroll image of a training build, and review precision, recall
and abstentions before replacing the model. This is a specialized classifier
plus pretrained OCR, not an end-to-end custom vision model.


#### Recognition accuracy benchmark

Use the private, grouped-by-build validation set, not a screenshot used to fit
either visual model. From another terminal, start Vite on localhost and run:

```bash
node scripts/benchmark-screenshot-recognition.mjs /path/to/private-cases.json http://127.0.0.1:5173 /tmp/recognition-report.json
```

The tool requires local Playwright and Chromium (optionally specify
`PLAYWRIGHT_MODULE` as the absolute package entry file and `CHROMIUM_PATH`
as the browser executable). It runs the real browser recognition pipeline,
blocks non-local requests, and reports exact fields, abstentions, false
matches and elapsed time without embedding screenshots in the report.
Each case is an object with `id`, `images` (relative paths in scroll order),
and an `expected` object: `character`, the exact internal catalog `variant`,
`stats` (speed, stamina, power, guts, wit), `aptitudes` (turf, dirt, sprint,
mile, medium, long, front, pace, late, end), `uniqueSkillLevel`, and `skills`
(the visible non-owner names, including exact circle ranks). Use separate
manual UI smoke tests to check review, append, save and reload.

### Skill impact

After running a race batch, open **Impact** in the analysis tabs. Choose an
entrant, a modeled skill (or all modeled skills), and the number of races
per skill. For each skill the tool reuses the first N baseline races, removes
only that active skill from the selected entrant, and simulates the same
stored field, conditions, tick interval and exact seeds. It does not regenerate
opponents or edit saved Umas. Removing an upgraded skill disables the active
rank without re-enabling its lower-rank prerequisite. Owner uniques can be
ablated too; unmodeled and unmapped skills are excluded, not assigned zero value; partially implemented skills are labeled.

The ranking is by simulated win-rate improvement (percentage points from
without to with the skill), then average time saved. Positive time saved
and places gained also favor retaining the skill. The row includes baseline
activation rate and the paired wins gained/lost. One win changes a 25-run
estimate by 4 percentage points. The conservative 95% paired interval is
computed from wins gained/lost, and a range including zero is marked uncertain.
It measures finite-pair sampling uncertainty for that fixed field only; not
real-game accuracy or simultaneous confidence across all rankings. With V4,
randomness is keyed by semantic events rather than a shared stream; earlier
engines can shift unrelated random draws. Even with V4, changed race state
can alter which events or skills occur. Test larger batches and different fields
before drawing conclusions. The engine and synthetic opponents
remain approximate, so these numbers describe this simulation, not actual
game win probabilities. Export the report for its exact setup, seed list,
engine/data provenance and metrics. Changing tabs, selecting a different batch,
or cancelling stops unfinished analysis; partial results are discarded.


### Build Planner

Run a batch, then choose **Planner**. It reuses the exact materialized field
instead of generating easier or harder opponents for each proposed build.

- **Stats:** choose a personal Uma, total displayed stat budget and objective.
  Optionally lock stats, set caps and preserve minimum stamina. Search a
  bounded set of allocations, then independently check one finalist.
- **Skills:** select skills and inherited uniques you can actually obtain, set
  the adjustable base skill-point budget, and optionally lock existing skills.
  Prerequisites are counted once and superseded ranks do not stack. Existing
  evolved, source-only or unpriced skills are kept fixed; account for their
  costs separately. No training/deck/inheritance acquisition is inferred.

Both searches compare the same opponents and paired seeds, separate search
seeds from independent evaluation seeds, show uncertainty and support cancel
and export. A failed holdout is reported as no improvement. Nothing is
automatically saved to your Uma Library. See [stat optimization](docs/stat-optimizer.md)
and [skill budget optimization](docs/skill-budget-optimizer.md).

### Team analysis

Assign explicit teams in Roster, run a batch and open **Teams**. The team
summary counts first-place wins and joint podium outcomes. Compare an alternate
saved Uma in one teammate's slot using the same field and exact baseline
seeds. Other entrants and entry metadata remain fixed, and the alternate
retains its own stats and skills. See [team analysis](docs/team-analysis.md).

### Observed race validation

The [observed race validation report](docs/observed-race-validation.md)
distinguishes external captures, historical measured mechanic rates and
synthetic tests. Use the pinned public-capture audit and strict observed-race
CLI to evaluate a model revision, rather than judging exact outcomes from
different random seeds. Game-version, missing-input and skill-coverage
limitations are explicit. Build Planner results are simulator-based estimates,
not validated tournament win probabilities.
