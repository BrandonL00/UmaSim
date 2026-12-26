# Team analysis and swaps

Team mode allows the simulator to evaluate teammate-sensitive behavior, including
opponent-targeted debuffs and skills scaled by a team's base-stat sums. It does
not make allied racers share finish positions or remove normal race interference.

1. Open **Roster**, switch to **Teams**, and put your Umas on one team. Add
   rival teams and assign opponents explicitly for a complete Champions Meeting
   (three teams, three distinct character identities within each).
2. Run a batch, then open the **Teams** analysis tab. Each team's win rate counts
   races where any of its members finished first. "Any top 3" counts races with
   at least one member on the podium, not the sum of member top-three rates.
   Member wins count actual winners, not a causal attribution of teammate value.
   Unassigned entrants count as separate individual rivals; this is a custom
   field, not a full three-team CM.
3. Under **Compare a swap**, select a team member and an alternate saved Uma
   that is not already racing. A different outfit of an unchanged teammate is
   unavailable as a replacement, because the same character cannot occupy
   multiple slots on the same team.
4. Choose 25 or 100 pairs (bounded by the completed batch's sample count),
   then compare. The baseline field, seed sequence, race-entry ID, mood, gate
   and popularity stay frozen; the replacement keeps its own character,
   aptitudes, stats, strategy, unique and skills. This keeps v4's keyed random
   draws aligned as far as different race states permit. No library edit,
   opponent regeneration or race-engine change is made.
5. Read the team win-rate difference first. A support build might never win
   personally but improve the unchanged teammates' win rates. See teammate
   finish-time/place differences and the number of paired wins lost/gained.
   A comparison can be cancelled and versioned JSON exported locally.

The reported conservative paired 95% interval describes sampling uncertainty
for this preselected swap in this fixed field; it does not account for engine
bias or the true opponent population. A range crossing zero means the result
is inconclusive. Repeatedly selecting the best-looking swap on the same seeds
is exploratory, not an independent validation. Confirm a promising composition
with a new batch seed and multiple independently generated or user-specified
fields. No claims of globally optimal synergy or real-game win rates are made.
