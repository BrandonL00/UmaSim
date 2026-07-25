# UmaSim Next Steps

This is a prioritized working backlog. The project remains Global-first, and
every item that affects simulator behavior must preserve the accuracy contract
in `.agents/AGENTS.md`.

## Urgent: reproduce and validate CM16 sprint results

- [ ] Investigate the **CM16 Ice Cup / Nakayama 1200m Turf (Outer)** field
  regression before changing more mechanics. Preserve the exact setup (seed
  `5a5c17c2`, firm, sunny, summer, 100 runs) and imported builds as a
  regression fixture. Compare it against the earlier believable result and
  identify the exact code/data/setup difference; do not assume the current
  skill-model diagnosis is complete.
- [ ] Validate activation chance, velocity duration, and concurrent-skill
  stacking against controlled in-game observations for that fixture. Keep
  unverified mechanics visibly approximate and do not present win rates as
  trustworthy until the discrepancy is explained.

## Next: race and track presets

- [ ] Add a `RacePreset` model separate from raw course geometry. A preset
  should capture event name, course/track ID, surface, distance, direction,
  ground/weather defaults, and source/server metadata.
- [ ] Seed canonical Global presets, starting with **Arima Kinen**. Applying a
  preset should populate Setup without overwriting the user's selected field.
- [ ] Add preset export/import as versioned JSON so a shared setup is
  reproducible and inspectable.
- [ ] Add Champions Meeting (CM) presets: event label, rules, course, and
  conditions. Treat a CM import as a reviewable draft until all fields resolve
  to known Global data.
- [ ] Add a preset details surface showing source, data snapshot version, and
  any inferred or unavailable conditions.

## Analysis and replay workflow

- [ ] Add finish-place and finish-time distributions to the Overview tab.
- [ ] Add outlier shortcuts: fastest win, slowest win, worst finish, and a
  selected Uma's representative run.
- [ ] Persist/export compact batch jobs (setup, seed family, per-run summary),
  then regenerate a detailed replay from any selected seed.
- [ ] Add controlled build comparison: duplicate a baseline, change one
  stat/aptitude/skill/strategy, and run both against the same seed family.
- [ ] Move large batch work off the main UI thread before increasing default
  batch sizes or adding comparison matrices.

## Engine fidelity and skill coverage

- [ ] Model the five **Ignited Spirit (Aoharu)** skills (SPD/STA/PWR/GUTS/WIT).
  First research and record the Global formula for Aoharu team-rank scaling,
  activation, and whether the learned skill's rank is tied to the training
  scenario rather than the race field's teams. Define the no-team case
  explicitly: the current engine treats unassigned runners as individual
  singleton teams, but Aoharu effects must remain unsupported until evidence
  establishes whether race-team membership is relevant at all.
- [ ] Turn the Global skill coverage report into a visible backlog, grouped by
  unsupported condition token and effect type.
- [ ] Add targeted condition tests for each supported token family and source
  case; only elevate accuracy status when evidence and a regression case exist.
- [ ] Expand hidden race state carefully: lane behavior, crowding, passing,
  cooldown/repeat activation, debuffs, and owner-versus-inherited unique skill
  behavior.
- [ ] Build a formula evidence register linking each approximation to research,
  assumptions, and validation scenarios.
- [ ] Add data-refresh checks for Global tracks, skills, cards, and character
  profiles; report snapshot age and source version in the UI.

## Build and field experience

- [ ] Add search, filters, sorting, and field presets to the Uma list drawer.
- [ ] Add a guided import review with unresolved-card/skill remediation and
  duplicate-build handling.
- [ ] Add accessible mobile/tablet behavior for the Setup panel, Uma drawer,
  analysis table, and hover-card information.
- [ ] Add keyboard-accessible runner details alongside hover cards.
