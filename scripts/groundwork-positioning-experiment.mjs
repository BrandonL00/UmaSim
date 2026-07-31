import { createServer } from "vite";

const groundworkSkillId = "gt-201601";
// Air Groove's CM16 build, excluding Groundwork itself.  These are deliberately
// shared by the entire field: they provide the three early activations that
// Groundwork requires without making those activations the treatment.
const sharedEnablerSkillIds = [
  "gt-100101", "gt-100511", "gt-200012", "gt-200132", "gt-200332",
  "gt-200331", "gt-200362", "gt-200432", "gt-200462", "gt-200461",
  "gt-200492", "gt-200582", "gt-200581", "gt-200652", "gt-200962",
  "gt-200961", "gt-200972", "gt-201631", "gt-202042",
];
const checkpointSeconds = [3, 10, 20, 40, 60];

async function main() {
  const runCount = readRunCount(process.argv.slice(2));
  const vite = await createServer({
    configFile: false,
    logLevel: "error",
    server: { middlewareMode: true },
    appType: "custom",
  });

  try {
    const [{ catalog }, { defaultRaceEngine }] = await Promise.all([
      vite.ssrLoadModule("/src/data/catalog.ts"),
      vite.ssrLoadModule("/src/domain/race/engineRegistry.ts"),
    ]);
    const variants = [
      { label: "no Groundwork / normal traffic", includeGroundwork: false, tuning: undefined },
      { label: "Groundwork / normal traffic", includeGroundwork: true, tuning: undefined },
      { label: "Groundwork / half traffic", includeGroundwork: true, tuning: { positioning: trafficTuning(0.5) } },
      { label: "Groundwork / zero traffic", includeGroundwork: true, tuning: { positioning: trafficTuning(0) } },
    ];

    console.log(`Groundwork positioning control | engine ${defaultRaceEngine.id} | ${runCount} runs`);
    console.log("Field: nine otherwise identical pace runners with Air Groove's shared CM16 skill package; only Groundwork Runner has Groundwork.");

    const rows = [];
    for (const variant of variants) {
      const setup = createControlSetup(catalog, variant.includeGroundwork);
      const checkpoints = new Map(checkpointSeconds.map((second) => [second, []]));
      const batch = await defaultRaceEngine.simulateRaceBatchWithProgress(setup, catalog, runCount, {
        tuning: variant.tuning,
        onRunComplete: (race) => collectCheckpointRanks(race, "groundwork", checkpoints),
      });
      const runner = batch.runners.find((entry) => entry.runnerId === "groundwork");
      if (!runner) throw new Error("Groundwork runner missing from batch summary.");

      rows.push({
        traffic: variant.label,
        winRate: `${runner.winRate.toFixed(1)}%`,
        averagePlace: runner.averagePlace.toFixed(2),
        averageTime: runner.averageFinishTime.toFixed(3),
        groundworkActivation: runner.skills.find((skill) => skill.skillId === groundworkSkillId)?.activationRate ?? 0,
        ...Object.fromEntries(checkpointSeconds.map((second) => [
          `rank@${second}s`,
          average(checkpoints.get(second) ?? []).toFixed(2),
        ])),
      });
    }

    console.table(rows);
  } finally {
    await vite.close();
  }
}

function createControlSetup(catalog, includeGroundwork) {
  const baseRunner = catalog.runners[0];
  const track = catalog.tracks.find((entry) => entry.id === "gt-10501");
  if (!baseRunner || !track) throw new Error("CM16 control fixture requires catalog runner data and gt-10501.");

  return {
    seed: "groundwork-positioning-control-v2",
    trackId: track.id,
    groundCondition: "firm",
    weather: "sunny",
    season: "summer",
    runners: Array.from({ length: 9 }, (_, index) => ({
      ...baseRunner,
      id: index === 0 ? "groundwork" : `control-${index}`,
      name: index === 0 ? "Groundwork Runner" : `Control ${index}`,
      stats: { speed: 1200, stamina: 600, power: 1000, guts: 600, wit: 1000 },
      aptitudes: {
        surface: { turf: "A", dirt: "G" },
        distance: { sprint: "A", mile: "A", medium: "A", long: "E" },
        strategy: { front: "D", pace: "A", late: "A", end: "G" },
      },
      strategy: "pace",
      mood: "normal",
      uniqueSkillId: undefined,
      skillIds: index === 0 && includeGroundwork
        ? [...sharedEnablerSkillIds, groundworkSkillId]
        : sharedEnablerSkillIds,
    })),
  };
}

function trafficTuning(multiplier) {
  return {
    trafficSpeedPenalty: multiplier,
    trafficAccelerationPenalty: multiplier,
    trafficLaneResistance: multiplier,
    boxedInPenalty: multiplier,
  };
}

function collectCheckpointRanks(race, runnerId, checkpoints) {
  for (const second of checkpointSeconds) {
    const snapshot = race.timeline.reduce((nearest, candidate) =>
      Math.abs(candidate.second - second) < Math.abs(nearest.second - second) ? candidate : nearest,
    );
    const rank = [...snapshot.runners]
      .sort((left, right) => right.distanceMeters - left.distanceMeters)
      .findIndex((runner) => runner.runnerId === runnerId) + 1;
    checkpoints.get(second)?.push(rank);
  }
}

function average(values) {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);
}

function readRunCount(args) {
  const index = args.indexOf("--runs");
  if (index < 0) return 200;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value < 1) throw new Error("--runs must be a positive integer.");
  return value;
}

await main();
