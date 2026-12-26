import type { StoredUma } from "../uma/types";
import { defaultRaceEngine, type BatchCatalog, type RaceEngine } from "./engineRegistry";
import type { RaceBatchResult } from "./engines/v1/simulateRaceBatch";
import type { Placement, RaceSetup } from "./engines/v1/types";
import { getRaceTeamKey } from "./engines/v4/teams";
import { pairedWinInterval, winEvidence } from "./pairedUncertainty";

export type TeamMemberSummary = {
  runnerId: string;
  name: string;
  wins: number;
  winRate: number;
  shareOfTeamWins: number | null;
};
export type TeamSummary = {
  key: string;
  teamId: string | undefined;
  name: string;
  members: TeamMemberSummary[];
  wins: number;
  winRate: number;
  topThreeRate: number;
  averageBestPlace: number;
  bestPlaceDistribution: number[];
  podiumCountDistribution: number[];
};
export type TeamComparisonProgress = { completed: number; total: number };
export type TeamComparisonResult = {
  engineId: RaceEngine["id"];
  teamKey: string;
  teamName: string;
  slotId: string;
  originalName: string;
  candidateId: string;
  candidateName: string;
  setup: RaceSetup;
  variant: RaceSetup;
  seeds: string[];
  baselineTeamWinRate: number;
  variantTeamWinRate: number;
  teamWinDeltaPp: number;
  winIntervalPp: [number, number];
  winEvidence: ReturnType<typeof winEvidence>;
  winsGained: number;
  winsLost: number;
  baselineBestPlace: number;
  variantBestPlace: number;
  baselineTopThreeRate: number;
  variantTopThreeRate: number;
  baselineSlotWinRate: number;
  candidateWinRate: number;
  baselineTeammateWinRate: number;
  variantTeammateWinRate: number;
  teammateDeltas: { runnerId: string; name: string; placesGained: number; secondsSaved: number }[];
};

type TeamGroup = { key: string; teamId: string | undefined; name: string; members: RaceSetup["runners"] };
function describeRunner(runner: Pick<StoredUma, "name" | "buildName">) {
  return runner.buildName ? `${runner.name} · ${runner.buildName}` : runner.name;
}
function groupTeams(setup: RaceSetup): TeamGroup[] {
  const groups = new Map<string, TeamGroup>();
  const uniqueIds = new Set<string>();
  for (const runner of setup.runners) {
    if (!runner.id || uniqueIds.has(runner.id)) throw new Error("Race entrant IDs must be unique.");
    uniqueIds.add(runner.id);
    const key = getRaceTeamKey(runner);
    if (!groups.has(key)) {
      const teamId = runner.teamId?.trim() || undefined;
      const name = teamId
        ? setup.teams?.find(team => team.id.trim() === teamId)?.name || teamId
        : describeRunner(runner);
      groups.set(key, { key, teamId, name, members: [] });
    }
    groups.get(key)!.members.push(runner);
  }
  return [...groups.values()];
}

/** Explicit three-teams-of-three with no duplicate character inside a team. */
export function isCmTeamField(setup: RaceSetup): boolean {
  const teams = groupTeams(setup);
  return teams.length === 3 && teams.every(team => team.teamId && team.members.length === 3 &&
    new Set(team.members.map(member => member.characterId)).size === 3);
}

function validatePlacements(placements: Placement[], runnerIds: Set<string>): Map<string, Placement> {
  if (placements.length !== runnerIds.size) throw new Error("Race results are missing entrants.");
  const byId = new Map<string, Placement>();
  const positions = new Set<number>();
  for (const placement of placements) {
    if (!runnerIds.has(placement.runnerId) || byId.has(placement.runnerId) ||
      !Number.isInteger(placement.place) || placement.place < 1 || placement.place > runnerIds.size ||
      positions.has(placement.place) || !Number.isFinite(placement.finishTime)) {
      throw new Error("Race results have invalid or duplicate placements.");
    }
    byId.set(placement.runnerId, placement);
    positions.add(placement.place);
  }
  return byId;
}

function validateBatch(batch: RaceBatchResult): void {
  if (!Number.isInteger(batch.runCount) || batch.runCount < 1 || batch.runs.length !== batch.runCount ||
      new Set(batch.runs.map(run => run.seed)).size !== batch.runCount) {
    throw new Error("Complete batch results with distinct seeds are required.");
  }
}

/** Aggregate existing runs only. Untagged entrants are singleton teams; podium
 * metrics are calculated jointly per race, never by summing member rates. */
export function summarizeRaceTeams(batch: RaceBatchResult): TeamSummary[] {
  validateBatch(batch);
  const groups = groupTeams(batch.setup);
  const ids = new Set(batch.setup.runners.map(runner => runner.id));
  const races = batch.runs.map(run => validatePlacements(run.placements, ids));
  return groups.map(group => {
    const winnerCounts = new Map(group.members.map(member => [member.id, 0]));
    const bestPlaceDistribution = Array.from({ length: ids.size }, () => 0);
    const podiumCountDistribution = Array.from({ length: Math.min(group.members.length, 3) + 1 }, () => 0);
    let wins = 0;
    let topThree = 0;
    let placeSum = 0;
    for (const race of races) {
      const results = group.members.map(member => race.get(member.id)!);
      const bestPlace = Math.min(...results.map(result => result.place));
      const podiumCount = results.filter(result => result.place <= 3).length;
      const winner = results.find(result => result.place === 1);
      if (winner) {
        wins++;
        winnerCounts.set(winner.runnerId, winnerCounts.get(winner.runnerId)! + 1);
      }
      topThree += Number(podiumCount > 0);
      placeSum += bestPlace;
      bestPlaceDistribution[bestPlace - 1]++;
      podiumCountDistribution[podiumCount]++;
    }
    return {
      key: group.key,
      teamId: group.teamId,
      name: group.name,
      members: group.members.map(member => {
        const memberWins = winnerCounts.get(member.id)!;
        return {
          runnerId: member.id,
          name: describeRunner(member),
          wins: memberWins,
          winRate: memberWins / races.length * 100,
          shareOfTeamWins: wins ? memberWins / wins * 100 : null,
        };
      }),
      wins,
      winRate: wins / races.length * 100,
      topThreeRate: topThree / races.length * 100,
      averageBestPlace: placeSum / races.length,
      bestPlaceDistribution,
      podiumCountDistribution,
    };
  }).sort((a, b) => b.wins - a.wins || a.averageBestPlace - b.averageBestPlace || a.name.localeCompare(b.name));
}

function getTeamSlot(setup: RaceSetup, slotId: string) {
  const groups = groupTeams(setup);
  const team = groups.find(group => group.members.some(member => member.id === slotId));
  const member = team?.members.find(runner => runner.id === slotId);
  if (!team || !member || !team.teamId) throw new Error("Choose an entrant assigned to a team.");
  if (team.members.length < 2 || team.members.length === setup.runners.length) throw new Error("Choose a team with teammates and opponents.");
  return { team, member };
}

export function getTeamCandidateBlocker(setup: RaceSetup, slotId: string, candidate: StoredUma): string | null {
  try {
    const { team, member } = getTeamSlot(setup, slotId);
    if (!candidate.id || !Number.isFinite(candidate.characterId)) return "Invalid saved build.";
    if (setup.runners.some(runner => runner.id === candidate.id && runner.id !== member.id)) return "This saved build is already racing.";
    if (team.members.some(runner => runner.id !== slotId && runner.characterId === candidate.characterId)) {
      return "Another outfit of this Uma is already on the team.";
    }
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid team.";
  }
}

/** Race identity stays attached to the slot, not the candidate's library ID.
 * This preserves keyed starting-grid and random-event draws across both races,
 * while allowing the candidate's actual stats, skills, and style to change. */
export function replaceTeamMember(setup: RaceSetup, slotId: string, candidate: StoredUma): RaceSetup {
  const reason = getTeamCandidateBlocker(setup, slotId, candidate);
  if (reason) throw new Error(reason);
  const { member } = getTeamSlot(setup, slotId);
  const replacement = {
    ...structuredClone(candidate),
    id: member.id,
    mood: member.mood,
    teamId: member.teamId,
    popularityRank: member.popularityRank,
    gateBlock: member.gateBlock,
  };
  return { ...setup, runners: setup.runners.map(runner => runner.id === slotId ? replacement : runner) };
}

/** A single preselected alternative, paired on the first N baseline seeds.
 * Repeated exploratory choices on the same seeds are not a holdout study. */
export async function compareTeamMember(
  batch: RaceBatchResult,
  catalog: BatchCatalog,
  slotId: string,
  candidate: StoredUma,
  sampleCount: number,
  options: { engine?: RaceEngine; signal?: AbortSignal; onProgress?: (progress: TeamComparisonProgress) => void } = {},
): Promise<TeamComparisonResult> {
  validateBatch(batch);
  if (!Number.isInteger(sampleCount) || sampleCount < 1 || sampleCount > Math.min(100, batch.runs.length)) {
    throw new Error("Invalid paired sample count (maximum 100).");
  }
  const checkAbort = () => { if (options.signal?.aborted) throw new DOMException("Team comparison cancelled.", "AbortError"); };
  checkAbort();
  const engine = options.engine ?? defaultRaceEngine;
  const setup = batch.setup;
  const { team, member } = getTeamSlot(setup, slotId);
  const variant = replaceTeamMember(setup, slotId, candidate);
  const memberIds = team.members.map(member => member.id);
  const ids = new Set(setup.runners.map(runner => runner.id));
  const baseline = batch.runs.slice(0, sampleCount).map(run => ({
    seed: run.seed,
    placements: validatePlacements(run.placements, ids),
  }));
  const teammateDeltas = team.members.filter(member => member.id !== slotId).map(member => ({
    runnerId: member.id, name: describeRunner(member), placesGained: 0, secondsSaved: 0,
  }));
  let baselineWins = 0, variantWins = 0, winsGained = 0, winsLost = 0;
  let baselineBestPlace = 0, variantBestPlace = 0, baselineTopThree = 0, variantTopThree = 0;
  let baselineSlotWins = 0, candidateWins = 0;
  options.onProgress?.({ completed: 0, total: sampleCount });
  for (let i = 0; i < baseline.length; i++) {
    checkAbort();
    const run = baseline[i]!;
    const race = engine.simulateRace({ ...variant, seed: run.seed }, catalog);
    const placements = validatePlacements(race.placements, ids);
    const beforeBest = Math.min(...memberIds.map(id => run.placements.get(id)!.place));
    const afterBest = Math.min(...memberIds.map(id => placements.get(id)!.place));
    const beforeWin = beforeBest === 1;
    const afterWin = afterBest === 1;
    baselineWins += Number(beforeWin);
    variantWins += Number(afterWin);
    winsGained += Number(!beforeWin && afterWin);
    winsLost += Number(beforeWin && !afterWin);
    baselineBestPlace += beforeBest;
    variantBestPlace += afterBest;
    baselineTopThree += Number(beforeBest <= 3);
    variantTopThree += Number(afterBest <= 3);
    baselineSlotWins += Number(run.placements.get(slotId)!.place === 1);
    candidateWins += Number(placements.get(slotId)!.place === 1);
    for (const delta of teammateDeltas) {
      const before = run.placements.get(delta.runnerId)!;
      const after = placements.get(delta.runnerId)!;
      delta.placesGained += before.place - after.place;
      delta.secondsSaved += before.finishTime - after.finishTime;
    }
    options.onProgress?.({ completed: i + 1, total: sampleCount });
    // Yield every race: a mobile race can be expensive. Do not retain timelines.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    checkAbort();
  }
  const pct = (count: number) => count / sampleCount * 100;
  const winIntervalPp = pairedWinInterval(winsGained, winsLost, sampleCount);
  return {
    engineId: engine.id,
    teamKey: team.key, teamName: team.name, slotId,
    originalName: describeRunner(member), candidateId: candidate.id, candidateName: describeRunner(candidate),
    setup, variant, seeds: baseline.map(run => run.seed),
    baselineTeamWinRate: pct(baselineWins), variantTeamWinRate: pct(variantWins),
    teamWinDeltaPp: pct(winsGained - winsLost), winIntervalPp, winEvidence: winEvidence(winIntervalPp), winsGained, winsLost,
    baselineBestPlace: baselineBestPlace / sampleCount, variantBestPlace: variantBestPlace / sampleCount,
    baselineTopThreeRate: pct(baselineTopThree), variantTopThreeRate: pct(variantTopThree),
    baselineSlotWinRate: pct(baselineSlotWins), candidateWinRate: pct(candidateWins),
    baselineTeammateWinRate: pct(baselineWins - baselineSlotWins), variantTeammateWinRate: pct(variantWins - candidateWins),
    teammateDeltas: teammateDeltas.map(delta => ({ ...delta, placesGained: delta.placesGained / sampleCount, secondsSaved: delta.secondsSaved / sampleCount })),
  };
}
