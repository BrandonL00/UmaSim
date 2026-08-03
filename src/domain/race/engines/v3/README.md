# V3 race engine

V3 is the active, experimental race-engine snapshot. V1 is frozen legacy
behavior; V2 freezes the post-1200 displayed-stat conversion. V3 preserves
that conversion and is the place where race-mechanics accuracy work occurs.

## What changed from V2

- **Stats:** all five displayed stats convert above 1200 as
  `1200 + (shown - 1200) / 2`, then receive mood and applicable modifiers;
  final values are capped at 2000.
- **Target speed:** uses documented style/phase target speeds, adds the Speed
  stat only in the final leg, and calculates last-spurt target speed from the
  final-leg target rather than an independent boosted coefficient.
- **Acceleration and start:** uses Power, aptitude, strategy/phase, slope,
  skill, and start-dash terms. Current longitudinal speed persists between
  ticks; start dash is capped at 85% of base speed to avoid carrying its +24
  acceleration past the game threshold.
- **Stamina and spurt planning:** models strategy-derived HP, velocity-based
  drain, recovery, minimum speed at zero HP, and a documented-style
  HP-feasible / delayed last-spurt planner.
- **Position and spatial behavior:** adds basic Position Keep, continuous
  lanes, traffic/front-block limits, overtake history, navigation effects, and
  final-straight dueling.
- **Skills and randomness:** models Global skill conditions/effects where data
  is available, uses base-Wit activation checks, and applies per-section Wit
  target-speed randomness outside the last spurt.

## Current evidence

The saved CM16 nine-runner replay (`gt-10501`, 100 races) changed materially
under V3: an older result led with Air Groove Build at 73% wins; current V3
has Sakura Bakushin O Build at 32%, Taiki builds at 35% combined, and the three
Air Groove builds at 24% combined. This is the direction expected by the user,
but it is a regression comparison—not proof of game parity.

V3 emits **raw simulation time**. The game’s result clock normally presents
raw time multiplied by 1.18 and may apply a course-specific display-time floor.
Do not compare a V3 raw time directly to the in-game displayed clock.

## Known limits

- Default integration is 0.5 seconds; game logic runs at 15 frames/second.
  Tick size has already been shown to change winner distribution.
- Position Keep omits several runner modes and modern pacemaker behavior.
- Lane policy, crowd groups, and side-block duration are approximations. These
  are priority gaps for Late Surgers and condition-gated navigation skills.
- Numeric slope gradients are not in imported track data, so uphill target
  loss and downhill acceleration/HP behavior are incomplete.
- Some skill conditions/effects and the delayed-spurt distance equation remain
  approximations pending a matched game fixture.
- The engine reports raw time only; display-time conversion is a presentation
  concern not yet part of the engine result type.

For replay evidence and the active investigation queue, see
[`/.agents/ENGINE_ACCURACY_INVESTIGATION.md`](../../../../../.agents/ENGINE_ACCURACY_INVESTIGATION.md).
