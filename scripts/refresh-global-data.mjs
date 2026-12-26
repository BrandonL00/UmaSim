import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
  console.error("Usage: npm run refresh:global -- [--check]");
  process.exit(2);
}
const check = args[0] === "--check";
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const dataDir = "src/data/generated";
const datasets = [
  ["import-gametora-character-cards.mjs", "gametoraGlobalCharacterCards.json", [["cards", "cardId"]]],
  ["import-gametora-skills.mjs", "gametoraGlobalSkills.json", [["skills", "id"]]],
  ["import-gametora-tracks.mjs", "gametoraGlobalTracks.json",
    [["tracks", "id"], ["racePresets", "id"], ["championsMeetingPresets", "id"]]],
];

function validate(data, fields, file) {
  const [main] = fields[0];
  if (data.server !== "global" || !Number.isFinite(Date.parse(data.generatedAt)) ||
      data.source?.provider !== "gametora.com" || data.count !== data[main]?.length) {
    throw new Error(`Unexpected metadata in ${file}`);
  }
  for (const [key, id] of fields) {
    const rows = data[key];
    if (!Array.isArray(rows) || !rows.length ||
        rows.some((row) => !["number", "string"].includes(typeof row?.[id])) ||
        new Set(rows.map((row) => row[id])).size !== rows.length) {
      throw new Error(`Empty catalog or invalid/duplicate IDs in ${file}:${key}`);
    }
  }
  if (data.tracks) {
    const ids = new Set(data.tracks.map(({ id }) => id));
    if (data.racePresets.some(({ trackId }) => !ids.has(trackId)) ||
        data.championsMeetingPresets.some(({ trackId, trackCandidateIds }) =>
          (trackId !== null && !ids.has(trackId)) ||
          !Array.isArray(trackCandidateIds) || trackCandidateIds.some((id) => !ids.has(id)))) {
      throw new Error(`Invalid preset course reference in ${file}`);
    }
  }
}

function comparable({ generatedAt, ...rest }) {
  return JSON.stringify(rest);
}

const tmp = await mkdtemp(path.join(tmpdir(), "umasim-global-"));
try {
  const changed = [];
  for (const [script, file, fields] of datasets) {
    // Each existing importer resolves its output relative to cwd. Stage all
    // results so a failed fetch or invalid dataset leaves the checkout alone.
    execFileSync(process.execPath, [path.join(here, script)], {
      cwd: tmp, timeout: 120_000, stdio: "inherit",
    });
    const target = path.join(root, dataDir, file);
    const current = JSON.parse(await readFile(target, "utf8"));
    const raw = await readFile(path.join(tmp, dataDir, file), "utf8");
    const next = JSON.parse(raw);
    validate(next, fields, file);
    const differs = comparable(current) !== comparable(next);
    console.log(`${file}: ${differs ? "changed" : "unchanged"} (${
      fields.map(([key]) => `${key} ${current[key].length} → ${next[key].length}`).join(", ")
    })`);
    if (differs) changed.push({ target, raw });
  }

  // V4 uses supplemental numerical fields stripped by the legacy importers.
  // Generate from the staged snapshots and their pinned raw URLs, not the
  // checkout's previous data. A failure must prevent *all* writes.
  const mechanicsFile = "v4MechanicsMetadata.json";
  execFileSync(process.execPath, [path.join(here, "generate-v4-mechanics-metadata.mjs")], {
    cwd: tmp, timeout: 120_000, stdio: "inherit",
  });
  const mechanicsTarget = path.join(root, dataDir, mechanicsFile);
  const mechanicsRaw = await readFile(path.join(tmp, dataDir, mechanicsFile), "utf8");
  const mechanics = JSON.parse(mechanicsRaw);
  const stagedSkills = JSON.parse(await readFile(path.join(tmp, dataDir, "gametoraGlobalSkills.json"), "utf8"));
  const stagedTracks = JSON.parse(await readFile(path.join(tmp, dataDir, "gametoraGlobalTracks.json"), "utf8"));
  const distinctIds = new Set(stagedSkills.skills.flatMap(skill => [skill.id, ...(skill.geneVersion ? [skill.geneVersion.id] : [])]));
  if (mechanics.source?.skillsHash !== stagedSkills.source.manifestHash ||
      mechanics.source?.tracksHash !== stagedTracks.source.trackHash ||
      mechanics.source?.skillsUrl !== stagedSkills.source.skillsUrl ||
      mechanics.source?.tracksUrl !== stagedTracks.source.tracksUrl ||
      Object.keys(mechanics.skills ?? {}).length !== distinctIds.size ||
      [...distinctIds].some(id => !(id in mechanics.skills)) ||
      stagedTracks.tracks.some(track => !(track.sourceCourseId in (mechanics.courses ?? {}))) ||
      !Array.isArray(mechanics.sourceOnly) ||
      new Set(mechanics.sourceOnly.map(skill=>skill.id)).size !== mechanics.sourceOnly.length ||
      ["210011","210012","210021","210022","210031","210032","210041","210042","210051","210052"].some(id => !distinctIds.has(id) && !mechanics.sourceOnly.some(skill=>skill.id===id))) {
    throw new Error("V4 metadata does not match staged skill/track snapshots.");
  }
  const mechanicsCurrent = JSON.parse(await readFile(mechanicsTarget, "utf8"));
  const mechanicsDiffers = JSON.stringify(mechanicsCurrent) !== JSON.stringify(mechanics);
  console.log(`${mechanicsFile}: ${mechanicsDiffers ? "changed" : "unchanged"} (${distinctIds.size} skill IDs)`);
  if (mechanicsDiffers) changed.push({ target: mechanicsTarget, raw: mechanicsRaw });

  if (check) {
    // Exit 1 means data changed; exit 2 means the check couldn't complete.
    if (changed.length) process.exitCode = 1;
  } else {
    for (const { target, raw } of changed) await writeFile(target, raw);
    if (changed.length) console.log("Review the diff, then run npm test and npm run build before deployment.");
  }
} catch (error) {
  console.error(`Global data refresh failed: ${error.message}`);
  process.exitCode = 2;
} finally {
  await rm(tmp, { recursive: true, force: true });
}
