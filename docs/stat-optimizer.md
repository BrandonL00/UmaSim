# Build planner: stat allocation v1

The planner asks a different question from skill impact: **given your selected
Uma and a displayed-stat budget, where should those points go?** It searches
candidate builds using the existing race engine, but cannot establish optimal
training choices in the real game without independently validated mechanics
and representative race fields.

## Inputs and controls

- Use a materialized fixed race field, with at least two entrants, and select a
  personal (not temporary/generated) entrant. Keep the same field, rules,
  card, skills, unique level, aptitudes, strategy, mood, team, gate and
  popularity metadata for every candidate.
- The default budget is the selected Uma's actual total displayed stats.
  Custom budgets must be integers between the sums of the chosen stat bounds.
  The reference is projected proportionally to the budget within those bounds,
  using integer largest-remainder rounding. With unchanged feasible budget,
  the original stats remain exactly the reference.
- By default, minimums are the smaller of the existing stat and 100;
  the maximums are the current Global Grand Masters base displayed caps
  (Speed 1500, Stamina 1400, Power 1500, Guts 1300 and Wit 1300).
  A known existing stat above its base cap may be retained but not increased
  beyond the observed value. Users can tighten either bound or lock a stat at
  its currently displayed value.
- Objective defaults to mean finishing place (lower is better). Win rate or
  average finish time are alternative objectives; when the primary objective
  ties, the other metrics break the tie. No guaranteed equal odds.

These constraints are limits on displayed points, **not** a scenario training,
support-deck, inheritance, or skill-point budget simulation. Equal totals can
have very different training costs. A suggested distribution may still be
difficult to obtain in a real career.

## Bounded search and independent evaluation

The first search stage makes diverse donor/recipient transfers from the
reference (step near 3.5% of budget); the second tries smaller transfers around
the best training candidate. All transfers retain the budget exactly and honor
the bounds. This is a bounded local search, not a global optimum; stronger
allocations outside the explored neighborhood may exist.

Every search allocation, including the reference, uses the same search seed bank.
Search uses at least a 0.5-second tick. The selected finalist is committed to
**before** examining independent holdout seeds, which use the actual race tick.
Both the finalist and reference receive precisely the same holdout seeds. If
the search winner fails to improve its objective on the holdout, report that
failure rather than trying additional finalists on the same holdout.

The default maximum is 12 allocations × 4 search races + 2 × 16 holdout
races = 80 simulation calls; optional thorough search is 24 × 6 + 2 × 32 =
208 calls. Actual count can be smaller when bounds leave fewer possible
allocations or the training winner is the reference. Time varies substantially
by course, field size, tick and device. Progress is updated and control returns
to the browser between races, so the operation can be cancelled.

The result shows the tested reference, candidate, exact changes, win rate,
mean place and finish time, and a conservative paired 95% win-rate difference
interval from discordant pairs. The point estimate is explicitly not confidence
in engine accuracy; a positive held-out estimate with an interval spanning zero
should be presented as uncertain, not as a demonstrated win-rate improvement.
The optimizer doesn't tune on final race seeds, change saved builds, regenerate
opponents, or control race outcomes.

## Reproduce

```sh
npm test -- --run src/tests/statOptimizer.test.ts
node scripts/benchmark-stat-optimizer.mjs
node scripts/benchmark-stat-optimizer.mjs --case=medium --thorough
```

The CLI benchmark uses synthetic fixed nine-runner fields and the actual
configured race engine. It measures runtime and independent test-seed outcomes;
it does not validate game predictions. Tests exercise projected budget, locked
stats, cap retention, impossible requests, common seeds, unchanged opponents,
cancellation, no holdout-based reselection, determinism and actual V4 races.

## Follow-on work

A future planner can search feasible skill sets/inherits under an SP budget and
source constraints, or several teammates together. Keep the same independent
evaluation discipline, extend objectives to team wins where appropriate, and
evaluate across externally representative fields. Treat any unvalidated
mechanics as model uncertainty, not a numeric probability of real-game success.
