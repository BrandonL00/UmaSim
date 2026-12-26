// Reproducible engine-only comparison. Synthetic profiles, NOT real CM win-rate data.
import { createServer } from "vite";

const runCount = Number(process.argv[2] ?? 30);
if (!Number.isInteger(runCount) || runCount < 1 || runCount > 100) throw new Error("Provide an integer race count from 1 to 100 per scenario.");
const vite = await createServer({ configFile: false, logLevel: "error", server: { middlewareMode: true }, appType: "custom" });
try {
  const { generateOpponents } = await vite.ssrLoadModule("/src/data/generatedOpponents.ts");
  const { characterTemplates } = await vite.ssrLoadModule("/src/data/characters.ts");
  const { catalog } = await vite.ssrLoadModule("/src/data/catalog.ts");
  const { globalSkillOptions, createGlobalSkillEngineMap } = await vite.ssrLoadModule("/src/data/skills.ts");
  const { resolveActiveSkillIds } = await vite.ssrLoadModule("/src/domain/skills/selection.ts");
  const { createSeededRandom } = await vite.ssrLoadModule("/src/domain/race/engines/v3/random.ts");
  const { defaultRaceEngine } = await vite.ssrLoadModule("/src/domain/race/engineRegistry.ts");
  const track = catalog.tracks.find(track => track.id === "gt-10504");
  const options = { track, seed: "benchmark-CM23", count: 8, groundCondition: "firm", weather: "sunny", season: "spring" };
  if (!track) throw new Error("Missing CM23 course");
  const { cardId, characterId, name, outfitTitle, variant, aptitudes, uniqueSkillId } = characterTemplates.find(card => card.cardId === 100301);
  const ace = {
    id: "synthetic-guide-ace", cardId, characterId, characterName: name, name, outfitTitle, variant,
    buildName: "Synthetic guide-level ace", strategy: "pace", mood: "normal", uniqueSkillId, uniqueSkillLevel: 4,
    aptitudes: { ...aptitudes, distance: { ...aptitudes.distance, medium: "S" } },
    stats: { speed: 1500, stamina: 850, power: 1250, guts: 780, wit: 1180 },
    skillIds: ["900101","200012","200172","200351","200352","200722","201102","201112","201312","201322","201902","200362","201591"].map(id => "gt-" + id),
  };
  const weaker = { ...catalog.runners[0], id: "synthetic-older-ace", mood: "normal" };
  // The old fill implementation drew random cards and gave every build the same stats
  // and two innate skills. A seeded Fisher-Yates replaces Math.random for a repeatable comparison.
  function legacy(count) {
    const random = createSeededRandom(options.seed);
    const cards = [...characterTemplates];
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards.slice(0, count).map((card, i) => ({
      id: "baseline-" + i, name: card.name, characterName: card.name, cardId: card.cardId,
      characterId: card.characterId, outfitTitle: card.outfitTitle, variant: card.variant, buildName: "Old filler",
      stats: { speed: 800, stamina: 800, power: 800, guts: 600, wit: 600 },
      aptitudes: card.aptitudes, strategy: card.defaultStrategy, mood: "normal",
      uniqueSkillId: card.uniqueSkillId, uniqueSkillLevel: 1, skillIds: card.innateSkillIds.slice(0, 2),
    }));
  }
  const average = values => values.reduce((total, value) => total + value, 0) / values.length;
  const round = value => Math.round(value * 100) / 100;
  const stats = runners => Object.fromEntries(["speed","stamina","power","guts","wit"].map(key => [key, Math.round(average(runners.map(runner => runner.stats[key])))]));
  const skillMap = createGlobalSkillEngineMap();
  const costs = runners => average(runners.map(runner => runner.skillIds.reduce((cost, id) => cost + (skillMap.get(id)?.cost ?? 0), 0)));
  const compatible = runners => runners.filter(runner => ["A", "S"].includes(runner.aptitudes.surface[track.surface]) && ["A", "S"].includes(runner.aptitudes.distance[track.distanceCategory]) && ["A", "S"].includes(runner.aptitudes.strategy[runner.strategy])).length;
  const rows = [];
  for (const player of [ace, weaker]) {
    for (const strength of ["legacy", "matched", "standard", "strong"]) {
      const start = performance.now();
      const opponents = strength === "legacy" ? legacy(options.count) : generateOpponents({...options, strength, selectedRunners:[player]});
      const generateMs = performance.now() - start;
      const batch = defaultRaceEngine.simulateRaceBatch({seed: "benchmark-race", trackId: track.id, groundCondition: options.groundCondition, weather: options.weather, season: options.season, runners: [player,...opponents]}, catalog, runCount);
      const summary = batch.runners.find(runner => runner.runnerId === player.id);
      rows.push({
        player: player.buildName, strength, runs: runCount, compatible: compatible(opponents) + "/" + opponents.length,
        activeSkills: round(average(opponents.map(runner => resolveActiveSkillIds(runner.skillIds, globalSkillOptions).length))),
        meanSkillCost: Math.round(costs(opponents)),
        meanStats: Object.values(stats(opponents)).join("/"),
        strategyMix: ["front","pace","late","end"].map(style => opponents.filter(runner => runner.strategy === style).length).join("/"),
        playerWins: summary.wins, playerMeanPlace: round(summary.averagePlace),
        playerMeanTime: round(summary.averageFinishTime),
        fieldWinnerTime: round(average(batch.runs.map(run => run.placements[0].finishTime))),
        generateMs: Math.round(generateMs),
      });
    }
  }
  console.log("CM23 synthetic model comparison (not game validation)");
  console.table(rows);
  const coverage = catalog.tracks.map(track => {
    const opponents = generateOpponents({...options, track, count: track.laneCount ?? 18});
    return {track: track.id, expected: track.laneCount ?? 18, count: opponents.length};
  });
  const failures = coverage.filter(row => row.expected !== row.count);
  if (failures.length) throw new Error("Catalog capacity failures: " + JSON.stringify(failures));
  console.log("Full-capacity generator coverage:", coverage.length, "/", catalog.tracks.length, "Global catalog tracks.");
} finally {
  await vite.close();
}
