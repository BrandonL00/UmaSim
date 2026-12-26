# Build planner: skill points v1

This optional search evaluates a player's explicitly available ordinary or
inherited skills against their fixed race field. It does **not** infer which
support cards, hints, scenario skills, character evolutions, or parents the
player can access, and it does not validate real game outcomes.

## Cost and acquisition

- Use the selected personal Uma's current paid skill portfolio as the reference,
  keeping the card, free owner unique and level, stats, aptitudes, strategy,
  mood, field and conditions fixed. A user can lock active paid skills.
- Specify a **total adjustable-portfolio** base catalog SP budget, not additional SP. Subtract estimated costs of any existing fixed skills separately; those costs are not assumed free. We do not
  silently discard existing skills if the reference exceeds that budget.
- Use the Global catalog costs **before hint discounts**, including the
  complete catalog prerequisite chain; shared prerequisites are only charged
  once. Superseded lower tiers are purchased where required but only the
  highest active tiers are simulated. The free owner unique is never purchased.
- Selecting an available skill explicitly asserts access to it and all its
  catalog prerequisites; the displayed eligibility list is only a catalog
  filter, not proof of acquisition. Inherited versions must be explicitly
  selected and the owner's own inherited unique is excluded. Owner uniques,
  evolutions, source-only and unpriced skills cannot be newly acquired by this
  optimizer.
- Existing known unpriceable skills (notably evolved or source-only skills)
  and unsupported known skills are preserved as fixed, non-adjustable skills.
  Their costs are **excluded** from the adjustable budget, not assumed zero.
  The UI must identify them and explain that the player must account for their
  SP costs separately. Unmapped names remain in the build, but are not
  simulated. Arbitrary unknown IDs and inconsistent tier selections are
  rejected rather than treated as silently valid. Evolved skills' acquisition
  and prerequisites remain unverified; this search does not invent costs or
  propose buying/removing them.

## Search and independent confirmation

Explore affordable additions, upgrades, and single unlocked active-tier swaps.
A second stage explores combinations around the best training allocation. The
search diversifies candidate IDs before spending more races on alternate swaps.
A candidate can only remove unlocked tiers, cannot exceed the requested
catalog-cost budget and is never selected if it becomes superseded by another
active tier. All newly introduced paid skills come from user-selected accessible
IDs or their catalog prerequisites. The scope is a bounded neighborhood;
up to 24 candidates can be offered, but not all affordable variants necessarily
receive simulations. Any untested offered skill IDs are returned in the result.

Use common search seeds for each portfolio, then choose one finalist before
examining an independent held-out seed bank. Both reference and finalist use
identical holdout seeds and actual race tick. Report mean place, win rate,
mean finish time and paired 95% win-rate interval. Do not re-select using
holdout data; display no improvement if the declared objective fails to improve
on holdout. A positive point estimate is not proof of better expected game
performance. The default 80-call maximum, optional thorough budget, yielding
and cancellation mirror the stat optimizer.

The reported candidate lists changes in active tier IDs **and** changes in
purchased IDs; e.g., buying a gold upgrade removes a white effect from the
active list but retains its prerequisite SP. Saved builds are never edited by
the search.

Tests: `npm test -- --run src/tests/skillBudgetOptimizer.test.ts`.
