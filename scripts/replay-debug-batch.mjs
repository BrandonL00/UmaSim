import { createReadStream } from "node:fs";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { createServer } from "vite";

const defaultLogPath = path.resolve("race-logs/debug/race-debug.ndjson");
const defaultOutputDirectory = path.resolve("race-logs/replays");

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const logPath = path.resolve(options.logPath ?? defaultLogPath);
  await access(logPath);

  const batches = await readCompletedBatches(logPath);
  const selected = selectBatch(batches, options);
  const batch = selected.payload;

  if (!batch?.setup || !batch?.baseSeed || !Number.isInteger(batch.runCount)) {
    throw new Error("Selected debug entry does not contain a complete batch setup.");
  }

  console.log(`Replaying batch ${selected.index}/${batches.length}: ${selected.loggedAt}`);
  console.log(`Session: ${selected.sessionId} | ${batch.setup.trackId} | seed: ${batch.baseSeed} | runs: ${batch.runCount}`);
  const experiment = applyMutations(batch.setup, options);
  if (experiment.changes.length) console.log(`Experiment: ${experiment.changes.join(" | ")}`);
  const tuning = options.tuningPath ? JSON.parse(await readFile(path.resolve(options.tuningPath), "utf8")) : undefined;
  if (tuning) console.log(`Tuning profile: ${path.resolve(options.tuningPath)}`);

  const vite = await createServer({
    configFile: false,
    logLevel: "error",
    server: { middlewareMode: true },
    appType: "custom",
  });

  try {
    const [{ globalTracks }, { defaultRaceEngine }, { createGlobalSkillEngineMap }] = await Promise.all([
      vite.ssrLoadModule("/src/data/tracks.ts"),
      vite.ssrLoadModule("/src/domain/race/engineRegistry.ts"),
      vite.ssrLoadModule("/src/data/skills.ts"),
    ]);
    const { simulateRaceBatchWithProgress, calculateSkillActivationChance } = defaultRaceEngine;
    const checkpointTotals = new Map();
    const replay = await simulateRaceBatchWithProgress(experiment.setup, {
      tracks: globalTracks,
      runners: experiment.setup.runners,
      skills: [],
    }, batch.runCount, {
      onRunComplete: (result) => collectCheckpointRanks(result, checkpointTotals),
      tuning,
    });

    printComparison(batch, replay, experiment.setup);
    printWitAndSkillAudit(experiment.setup, replay, createGlobalSkillEngineMap(), calculateSkillActivationChance);
    printPositionAudit(experiment.setup, checkpointTotals, replay.runCount);

    if (options.write) {
      await mkdir(defaultOutputDirectory, { recursive: true });
      const outputPath = path.join(defaultOutputDirectory, `replay-${safeFilePart(selected.loggedAt)}-${batch.setup.trackId}.json`);
      await writeFile(outputPath, `${JSON.stringify({
        version: 1,
        kind: "debug-batch-replay",
        source: {
          logPath,
          batchIndex: selected.index,
          loggedAt: selected.loggedAt,
          sessionId: selected.sessionId,
        },
        recorded: batch,
        experiment: { changes: experiment.changes, setup: experiment.setup },
        tuning,
        replay,
      }, null, 2)}\n`, "utf8");
      console.log(`Saved replay comparison: ${outputPath}`);
    }
  } finally {
    await vite.close();
  }
}

function parseArguments(argumentsList) {
  const options = { write: false, equalField: false, removedSkills: [], clearedSkillRunners: [], statChanges: [] };

  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index];
    if (argument === "--write") options.write = true;
    else if (argument === "--equal-field") options.equalField = true;
    else if (argument === "--log") options.logPath = requireValue(argumentsList, ++index, argument);
    else if (argument === "--tuning") options.tuningPath = requireValue(argumentsList, ++index, argument);
    else if (argument === "--batch") options.batchIndex = Number(requireValue(argumentsList, ++index, argument));
    else if (argument === "--session") options.sessionId = requireValue(argumentsList, ++index, argument);
    else if (argument === "--without-skill") options.removedSkills.push(requireValue(argumentsList, ++index, argument));
    else if (argument === "--clear-skills") options.clearedSkillRunners.push(requireValue(argumentsList, ++index, argument));
    else if (argument === "--set-stat") options.statChanges.push(requireValue(argumentsList, ++index, argument));
    else if (argument === "--help") {
      console.log("Usage: npm run replay:debug -- [--batch N] [--session ID] [--log PATH] [--tuning PROFILE.json] [--equal-field] [--without-skill RUNNER:SKILL] [--clear-skills RUNNER] [--set-stat RUNNER:STAT:VALUE] [--write]");
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }

  if (options.batchIndex !== undefined && (!Number.isInteger(options.batchIndex) || options.batchIndex < 1)) {
    throw new Error("--batch must be a positive, one-based batch index.");
  }

  return options;
}

function requireValue(argumentsList, index, flag) {
  const value = argumentsList[index];
  if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value.`);
  return value;
}

async function readCompletedBatches(logPath) {
  const batches = [];
  const lines = createInterface({ input: createReadStream(logPath, { encoding: "utf8" }), crlfDelay: Infinity });

  for await (const line of lines) {
    if (!line.includes('"event":"batch-complete"')) continue;
    const entry = JSON.parse(line);
    if (entry.event === "batch-complete") batches.push(entry);
  }

  if (batches.length === 0) throw new Error(`No completed batches found in ${logPath}.`);
  return batches;
}

function selectBatch(batches, options) {
  let candidates = batches;
  if (options.sessionId) candidates = candidates.filter((entry) => entry.sessionId === options.sessionId);
  if (candidates.length === 0) throw new Error("No completed batches match the requested session.");

  if (options.batchIndex !== undefined) {
    const entry = batches[options.batchIndex - 1];
    if (!entry) throw new Error(`Batch ${options.batchIndex} does not exist; log contains ${batches.length} completed batches.`);
    if (options.sessionId && entry.sessionId !== options.sessionId) {
      throw new Error(`Batch ${options.batchIndex} does not belong to session ${options.sessionId}.`);
    }
    return { ...entry, index: options.batchIndex };
  }

  const entry = candidates.at(-1);
  return { ...entry, index: batches.indexOf(entry) + 1 };
}

function applyMutations(setup, options) {
  const runners = setup.runners.map((runner) => ({ ...runner, stats: { ...runner.stats }, skillIds: [...runner.skillIds] }));
  const changes = [];

  if (options.equalField) {
    for (const runner of runners) {
      runner.stats = { speed: 1200, stamina: 600, power: 1000, guts: 600, wit: 1000 };
      runner.mood = "normal";
      runner.strategy = "pace";
      runner.uniqueSkillId = "missing-unique-skill";
      runner.skillIds = [];
      runner.aptitudes = {
        surface: { turf: "A", dirt: "A" },
        distance: { sprint: "A", mile: "A", medium: "A", long: "A" },
        strategy: { front: "A", pace: "A", late: "A", end: "A" },
      };
    }
    changes.push("equal field: identical stats, aptitudes, pace strategy, mood, and no skills");
  }

  for (const value of options.clearedSkillRunners) {
    const runner = findRunner(runners, value);
    runner.skillIds = [];
    runner.uniqueSkillId = "missing-unique-skill";
    changes.push(`${runner.buildName ?? runner.name}: cleared equipped and unique skills`);
  }

  for (const value of options.removedSkills) {
    const [runnerReference, skillId] = splitArgument(value, 2, "--without-skill RUNNER:SKILL");
    const runner = findRunner(runners, runnerReference);
    const before = runner.skillIds.length;
    runner.skillIds = runner.skillIds.filter((candidate) => candidate !== skillId);
    const removedUnique = runner.uniqueSkillId === skillId;
    if (removedUnique) runner.uniqueSkillId = "missing-unique-skill";
    if (before === runner.skillIds.length && !removedUnique) {
      throw new Error(`${runnerReference} does not have skill ${skillId}.`);
    }
    changes.push(`${runner.buildName ?? runner.name}: removed ${skillId}`);
  }

  for (const value of options.statChanges) {
    const [runnerReference, stat, rawValue] = splitArgument(value, 3, "--set-stat RUNNER:STAT:VALUE");
    const statValue = Number(rawValue);
    if (!Number.isFinite(statValue) || statValue < 1) throw new Error(`Invalid stat value: ${rawValue}.`);
    const runner = findRunner(runners, runnerReference);
    if (!Object.hasOwn(runner.stats, stat)) throw new Error(`Unknown stat ${stat}; use speed, stamina, power, guts, or wit.`);
    runner.stats[stat] = statValue;
    changes.push(`${runner.buildName ?? runner.name}: ${stat}=${statValue}`);
  }

  return { setup: { ...setup, runners }, changes };
}

function splitArgument(value, expectedParts, usage) {
  const parts = value.split(":");
  if (parts.length !== expectedParts || parts.some((part) => !part)) throw new Error(`Expected ${usage}.`);
  return parts;
}

function findRunner(runners, reference) {
  const matches = runners.filter((runner) => runner.id === reference || runner.buildName === reference || runner.name === reference);
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) throw new Error(`No runner matches ${reference}. Use its exact build name or runner ID.`);
  throw new Error(`${reference} is ambiguous; use the runner ID instead.`);
}

function printComparison(recorded, replay, replaySetup) {
  const recordedByRunner = new Map(recorded.runners.map((runner) => [runner.runnerId, runner]));
  const buildsByRunner = new Map(replaySetup.runners.map((runner) => [runner.id, runner.buildName ?? runner.name]));
  const rows = replay.runners.map((runner) => {
    const prior = recordedByRunner.get(runner.runnerId);
    return {
      build: buildsByRunner.get(runner.runnerId) ?? runner.runnerName,
      recordedWinRate: prior?.winRate ?? "n/a",
      replayWinRate: runner.winRate,
      winRateDelta: prior ? round(runner.winRate - prior.winRate) : "n/a",
      recordedAveragePlace: prior?.averagePlace ?? "n/a",
      replayAveragePlace: runner.averagePlace,
      placeDelta: prior ? round(runner.averagePlace - prior.averagePlace) : "n/a",
      recordedAverageTime: prior?.averageFinishTime ?? "n/a",
      replayAverageTime: runner.averageFinishTime,
    };
  });

  console.table(rows);
}

function printWitAndSkillAudit(setup, replay, globalSkillById, calculateSkillActivationChance) {
  const summaryByRunner = new Map(replay.runners.map((runner) => [runner.runnerId, runner]));
  const rows = setup.runners.map((runner) => {
    const summary = summaryByRunner.get(runner.id);
    const skillIds = [runner.uniqueSkillId, ...runner.skillIds].filter(Boolean);
    const nonPassiveSkills = skillIds.filter((skillId) => {
      const skill = globalSkillById.get(skillId);
      return skill && !skill.conditionGroups.every((group) => group.baseTimeMs === -1);
    });
    const activations = summary?.skills
      .filter((skill) => skill.modeled)
      .reduce((total, skill) => total + skill.activationCount, 0) ?? 0;

    return {
      build: runner.buildName ?? runner.name,
      baseWit: runner.stats.wit,
      predictedWitCheck: `${round(calculateSkillActivationChance(runner.stats.wit) * 100)}%`,
      nonPassiveModeledSkills: nonPassiveSkills.length,
      modeledActivationsPerRace: round(activations / replay.runCount),
      highObservedActivationSkills: (summary?.skills ?? [])
        .filter((skill) => skill.modeled && skill.activationRate >= 90)
        .map((skill) => `${skill.skillName} ${round(skill.activationRate)}%`)
        .join(", ") || "—",
    };
  });

  console.log("Wit and skill audit (activation rates include both the Wit check and condition eligibility):");
  console.table(rows);
}

function collectCheckpointRanks(result, totals) {
  for (const second of [3, 10, 20, 40, 60]) {
    const snapshot = result.timeline.reduce((nearest, candidate) =>
      Math.abs(candidate.second - second) < Math.abs(nearest.second - second) ? candidate : nearest,
    );
    [...snapshot.runners]
      .sort((left, right) => right.distanceMeters - left.distanceMeters)
      .forEach((runner, index) => {
        const entry = totals.get(runner.runnerId) ?? {};
        entry[second] = (entry[second] ?? 0) + index + 1;
        totals.set(runner.runnerId, entry);
      });
  }
}

function printPositionAudit(setup, checkpointTotals, runCount) {
  const rows = setup.runners.map((runner) => {
    const totals = checkpointTotals.get(runner.id) ?? {};
    return {
      build: runner.buildName ?? runner.name,
      "rank@3s": round((totals[3] ?? 0) / runCount),
      "rank@10s": round((totals[10] ?? 0) / runCount),
      "rank@20s": round((totals[20] ?? 0) / runCount),
      "rank@40s": round((totals[40] ?? 0) / runCount),
      "rank@60s": round((totals[60] ?? 0) / runCount),
    };
  });

  console.log("Average race position at checkpoints (lower is better):");
  console.table(rows);
}

function safeFilePart(value) {
  return value.replace(/[:.]/g, "-");
}

function round(value) {
  return Math.round(value * 100) / 100;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
