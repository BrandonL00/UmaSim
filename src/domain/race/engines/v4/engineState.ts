import { globalSkillOptions, globalSkills, unmodeledSourceSkillOptions } from "../../../../data/skills";
import { resolveActiveSkillIds, type SelectableSkill } from "../../../skills/selection";
import type { StatBlock } from "../../../uma/types";
import { adjustStats, baseStats, staminaBudget } from "./formulas";
import { calculateRushProbability, createRushState, type RushState } from "./rush";
import { rollSeededSkillActivation, type SkillActivationRoll } from "./skillActivation";
import { createKeyedRandom, keyedRandom } from "./random";
import type { RaceTuningProfile } from "./tuning";
import { createDuelState, type DuelState } from "./dueling";
import { createPositionKeepState, type PositionKeepState } from "./positionKeep";
import { createSpurtPlan, type SpurtPlan } from "./spurtPlan";
import {
  canModelGlobalSkill,
  resolveGlobalSkillActivation,
  type AdditionalSkillBonus,
  type GlobalSkillContext,
  type SkillRandomState,
} from "./globalSkillModel";
import type { TrafficSnapshot } from "./traffic";
import { getCourseSkillGeometry, requiresWitCheck } from "./skillMetadata";
import type {
  GroundCondition,
  RacePhase,
  RaceRunner,
  RaceSetup,
  RunnerTick,
  Track,
  TrackSegment,
  Weather,
} from "./types";

export type ActiveEffect = {
  skillId: string;
  expiresAt: number;
  speed: number;
  currentSpeed: number;
  naturalDeceleration: boolean;
  acceleration: number;
  navigation: number;
  visibility?: number;
  fixedLane?: number;
  startedAt?: number;
  additionalBonuses?: Array<AdditionalSkillBonus & { applied: number }>;
  orderGainDurationSeconds?: number;
  durationExtensionCount?: number;
  stats: Partial<StatBlock>;
};

export type RunnerSpatialState = {
  lastEvaluatedDistanceMeters: number;
  lane: number;
  targetLane: number;
  /** Lateral velocity in course-widths per second. */
  laneVelocity: number;
  laneChangeProgress: number;
  /** Short overtake persistence after the physical blocker clears. */
  laneAvoidanceHoldSeconds?: number;
  moveLane: 0 | 1 | 2;
  blockedFront: boolean;
  blockedFrontSeconds: number;
  blockedSide: boolean;
  blockedSideSeconds: number;
  nearCount: number;
  infrontNearLaneTime: number;
  behindNearLaneTime: number;
  behindNearLaneTimeSet1: number;
  bashinDiffInfront: number | null;
  bashinDiffBehind: number | null;
  lastOrder: number;
  overtakeCount: number;
  overtakesMiddle: number;
  overtakesLateRace: number;
  overtakesLateCorners: number;
  overtakesAfterFinalCorner: number;
  hasEnteredFinalCorner: boolean;
  hasEnteredLastStraight: boolean;
  overtakeTargetSeconds: number;
  overtakeTargetLane?: number;
  asOvertakeTargetSeconds: number;
  orderRateIn20Continue: boolean;
  orderRateIn50Continue: boolean;
  orderRateIn80Continue: boolean;
  orderRateOut20Continue: boolean;
  orderRateOut40Continue: boolean;
  orderRateOut50Continue: boolean;
  orderRateOut70Continue: boolean;
  changeOrderHistory: number[];
};

export type RunnerTriggerState = {
  triggeredSkillIds: Set<string>;
  activatedGroupIndexes: Record<string, Set<number>>;
  metPreconditions: Record<string, Set<number>>;
  /** Permanent stat skills already merged during runtime initialization. */
  preAppliedStatSkillIds: Set<string>;
  randomProfiles: Record<string, SkillRandomState>;
  skillActivationRolls?: Record<string, SkillActivationRoll>;
  activationHistory: Array<{
    skillId: string;
    second: number;
    phase: RacePhase;
    recoveredStamina: boolean;
    distanceRate: number;
  }>;
};

export type RunnerRivalState = {
  pressuredByIds: string[];
  pressureTargetId: string | null;
};

export type RunnerTrafficState = {
  frontTrafficLevel: number;
  sideTrafficLevel: number;
  crowdDensity: number;
  frontRivalCount: number;
  sideRivalCount: number;
  innerLaneBlocked: boolean;
  outerLaneBlocked: boolean;
  escapeRouteAvailable: boolean;
  boxedIn: boolean;
  frontBlockSpeedCapFactor: number;
};

export type RuntimeRunner = {
  build: RaceRunner;
  /** Deterministic per-race grid order, independent of the roster array order. */
  startOrder?: number;
  adjustedStats: StatBlock;
  baseStatBlock: StatBlock;
  teamBaseStatSums: StatBlock;
  isRunaway: boolean;
  passiveVisibility: number;
  resolvedSkillIds: string[];
  distanceMeters: number;
  speed: number;
  targetSpeed: number;
  stamina: number;
  maxStamina: number;
  topSpeed: number;
  finishTime?: number;
  activeEffects: ActiveEffect[];
  speedTotal: number;
  tickCount: number;
  staminaSpent: number;
  startDashComplete: boolean;
  startDelaySeconds: number;
  startDelayRemainingSeconds: number;
  isBadStart: boolean;
  rush: RushState;
  duel: DuelState;
  positionKeep: PositionKeepState;
  spurtPlan: SpurtPlan;
  sectionRandom: { index: number; targetSpeedBonus: number };
  spatial: RunnerSpatialState;
  triggers: RunnerTriggerState;
  rival: RunnerRivalState;
  traffic: RunnerTrafficState;
};

export type StandingSnapshot = {
  runner: RuntimeRunner;
  order: number;
};

export type RunnerNeighbors = {
  aheadRunner?: RuntimeRunner;
  behindRunner?: RuntimeRunner;
  bashinDiffInfront: number | null;
  bashinDiffBehind: number | null;
  nearCount: number;
  infrontNearLane: boolean;
  behindNearLane: boolean;
  behindNearLaneSet1: boolean;
  blockedFront: boolean;
  blockedSide: boolean;
};

export type RaceRuntimeState = {
  track: Track;
  weather: Weather;
  groundCondition: GroundCondition;
  runners: RuntimeRunner[];
};

type StartingGridSlot = {
  order: number;
  lane: number;
  gateBlock: number;
};

export function createRaceRuntimeState(
  setup: RaceSetup,
  track: Track,
  catalogSkills: SelectableSkill[],
  globalSkillById: Map<string, (typeof globalSkills)[number]>,
  tuning: RaceTuningProfile,
): RaceRuntimeState {
  const selectionSkills = [...catalogSkills, ...globalSkillOptions, ...unmodeledSourceSkillOptions];
  const startingGrid = buildStartingGrid(setup);
  const resolvedSkillsByRunner = new Map(setup.runners.map(runner => [
    runner.id, resolveActiveSkillIds([runner.uniqueSkillId, ...runner.skillIds], selectionSkills),
  ]));
  const runners = setup.runners.map((runner) =>
    createRuntimeRunner(
      setup,
      track,
      runner,
      startingGrid.get(runner.id)!,
      selectionSkills,
      resolvedSkillsByRunner,
      globalSkillById,
      tuning,
    ),
  );

  for (const runner of runners) {
    runner.teamBaseStatSums = runners.filter(member => member === runner ||
      (runner.build.teamId !== undefined && member.build.teamId === runner.build.teamId),
    ).reduce((sum, member) => ({
      speed:sum.speed+member.baseStatBlock.speed, stamina:sum.stamina+member.baseStatBlock.stamina,
      power:sum.power+member.baseStatBlock.power, guts:sum.guts+member.baseStatBlock.guts, wit:sum.wit+member.baseStatBlock.wit,
    }), {speed:0,stamina:0,power:0,guts:0,wit:0});
  }
  return {
    track,
    weather: setup.weather,
    groundCondition: setup.groundCondition,
    runners,
  };
}

/**
 * Draws a repeatable starting grid from the race seed. This keeps brackets
 * random between batch seeds while making replays exact and roster order inert.
 */
function buildStartingGrid(setup: RaceSetup): Map<string, StartingGridSlot> {
  const ranked = [...setup.runners]
    .map((runner) => ({ runner, rank: seededGridRank(setup.seed, runner.id) }))
    .sort((left, right) => left.rank - right.rank || left.runner.id.localeCompare(right.runner.id));
  const runnerCount = Math.max(ranked.length, 1);

  return new Map(ranked.map(({ runner }, order) => [runner.id, {
    order,
    // One horse lane is 1/18th of a course width. Keep this continuous from
    // the grid onward; lane_type is derived only for skill conditions.
    lane: 0.05 + (order % 18) / 18,
    gateBlock: Math.min(8, Math.floor((order * 8) / runnerCount) + 1),
  }]));
}

function seededGridRank(seed: string, runnerId: string) {
  return keyedRandom(seed, runnerId, "starting-grid");
}

function createRuntimeRunner(
  setup: RaceSetup,
  track: Track,
  runner: RaceRunner,
  gridSlot: StartingGridSlot,
  selectionSkills: SelectableSkill[],
  resolvedSkillsByRunner: Map<string, string[]>,
  globalSkillById: Map<string, (typeof globalSkills)[number]>,
  tuning: RaceTuningProfile,
): RuntimeRunner {
  const build = { ...runner, gateBlock: runner.gateBlock ?? gridSlot.gateBlock };
  const baseStatBlock = baseStats(build.stats, build.mood);
  const adjustedStats = adjustStats(build.stats, build.mood, setup.groundCondition, track.surface);
  const resolvedSkillIds = resolvedSkillsByRunner.get(build.id)!;
  const skillActivationRolls = buildSkillActivationRolls(
    resolvedSkillIds,
    baseStatBlock.wit,
    selectionSkills,
    globalSkillById,
    setup.seed,
    build.id,
  );
  const randomProfiles = buildSkillRandomProfiles(resolvedSkillIds, globalSkillById, track, setup.seed, build.id);
  const runningStyleCountSame = setup.runners.filter(member => member.strategy === build.strategy).length;
  const initialSkillContext: GlobalSkillContext = {
    second: 0,
    elapsedMs: 0,
    previousDistanceMeters: 0,
    distanceMeters: 0,
    activatedSkillCount: 0,
    baseSpeed: baseStatBlock.speed,
    basePower: baseStatBlock.power,
    grade: setup.grade,
    isDirtGrade: track.venueId === undefined ? undefined : [10101, 10103, 10104, 10105].includes(track.venueId),
    phase: "early",
    order: 1,
    runnerCount: setup.runners.length,
    orderRate: setup.runners.length > 0 ? 100 / setup.runners.length : 100,
    distanceRate: 0,
    remainDistance: track.distanceMeters,
    hpPercent: 100,
    strategy: build.strategy,
    runningStyleCountSame,
    runningStyleCountSameRate: 100 * runningStyleCountSame / Math.max(setup.runners.length, 1),
    weather: setup.weather,
    season: setup.season ?? "spring",
    popularityRank: build.popularityRank,
    gateBlock: build.gateBlock,
    runningStyleEqualPopularityOne: setup.runners.find((entry) => entry.popularityRank === 1)?.strategy === build.strategy,
    groundCondition: setup.groundCondition,
    surface: track.surface,
    distanceCategory: track.distanceCategory,
    isBasisDistance: track.distanceMeters % 400 === 0,
    isFinalCornerLaterHalf: false,
    rotation: track.direction ?? "straight",
    trackId: track.venueId,
    laneType: gridSlot.lane <= 0.2 ? 0 : gridSlot.lane <= 0.4 ? 1 : gridSlot.lane <= 0.6 ? 2 : 3,
    isMoveLane: 0,
    changeOrder: 0,
    isOvertake: false,
    bashinDiffInfront: null,
    bashinDiffBehind: null,
    nearCount: 0,
    infrontNearLaneTime: 0,
    behindNearLaneTime: 0,
    behindNearLaneTimeSet1: 0,
    blockedFront: false,
    blockedFrontSeconds: 0,
    blockedSideSeconds: 0,
  };
  // Pre-race effects must evaluate the same keyed roll and field-dependent
  // gate as their first in-race activation. Otherwise absent/missed passives
  // silently change HP and movement before a trace reports any activation.
  const initialContextForSkill = (skillId: string): GlobalSkillContext => ({
    ...initialSkillContext,
    skillRandomState: randomProfiles[skillId],
    sameSkillHorseCount: [...resolvedSkillsByRunner.values()].filter(ids => ids.includes(skillId)).length,
  });
  const passiveSkillState = applyPassiveGlobalSkillStats(
    resolvedSkillIds,
    adjustedStats,
    globalSkillById,
    initialContextForSkill,
    skillActivationRolls,
  );
  const passiveStats = passiveSkillState.stats;
  const isRunaway = passiveSkillState.runaway && build.strategy === "front";
  const passiveWitBonus = passiveStats.wit - adjustedStats.wit;
  const rushProbability = calculateRushProbability(
      build.stats.wit,
      build.mood,
      build.aptitudes.strategy[build.strategy],
      passiveWitBonus,
    ) + resolveRushProbabilityModifier(resolvedSkillIds, globalSkillById, initialContextForSkill, skillActivationRolls);
  const rush = createRushState(
    Math.min(Math.max(rushProbability, 0), 1),
    track.distanceMeters,
    createKeyedRandom(setup.seed, build.id, "rush-schedule"),
  );
  const rawStartDelaySeconds = keyedRandom(setup.seed, build.id, "raw-start-delay") * 0.1;
  const startDelayEffects = resolveStartDelayEffects(
    resolvedSkillIds,
    globalSkillById,
    initialContextForSkill,
    skillActivationRolls,
  );
  const startDelaySeconds = (startDelayEffects.fixedSeconds ?? rawStartDelaySeconds) * startDelayEffects.multiplier;
  const startingSpeed = 3; // Fixed initial speed; not an independent random event.
  const maxStamina = staminaBudget(passiveStats.stamina, build.strategy, track.distanceMeters, tuning, isRunaway);

  return {
    build,
    startOrder: gridSlot.order,
    adjustedStats: passiveStats,
    baseStatBlock,
    teamBaseStatSums:baseStatBlock,
    isRunaway,
    passiveVisibility: passiveSkillState.visibility,
    resolvedSkillIds,
    distanceMeters: 0,
    speed: startingSpeed,
    targetSpeed: startingSpeed,
    stamina: maxStamina,
    maxStamina,
    topSpeed: startingSpeed,
    activeEffects: [],
    speedTotal: 0,
    tickCount: 0,
    staminaSpent: 0,
    startDashComplete: false,
    startDelaySeconds,
    startDelayRemainingSeconds: startDelaySeconds,
    isBadStart: startDelaySeconds > 0.08,
    rush,
    duel: createDuelState(),
    positionKeep: createPositionKeepState(),
    spurtPlan: createSpurtPlan(),
    sectionRandom: { index: -1, targetSpeedBonus: 0 },
    spatial: {
      lastEvaluatedDistanceMeters: 0,
      lane: gridSlot.lane,
      targetLane: gridSlot.lane,
      laneVelocity: 0,
      laneChangeProgress: 0,
      moveLane: 0,
      blockedFront: false,
      blockedFrontSeconds: 0,
      blockedSide: false,
      blockedSideSeconds: 0,
      nearCount: 0,
      infrontNearLaneTime: 0,
      behindNearLaneTime: 0,
      behindNearLaneTimeSet1: 0,
      bashinDiffInfront: null,
      bashinDiffBehind: null,
      lastOrder: 1,
      overtakeCount: 0,
      overtakesMiddle: 0,
      overtakesLateRace: 0,
      overtakesLateCorners: 0,
      overtakesAfterFinalCorner: 0,
      hasEnteredFinalCorner: false,
      hasEnteredLastStraight: false,
      overtakeTargetSeconds: 0,
      asOvertakeTargetSeconds: 0,
      orderRateIn20Continue: true,
      orderRateIn50Continue: true,
      orderRateIn80Continue: true,
      orderRateOut20Continue: true,
      orderRateOut40Continue: true,
      orderRateOut50Continue: true,
      orderRateOut70Continue: true,
      changeOrderHistory: [],
    },
    triggers: {
      triggeredSkillIds: new Set<string>(),
      activatedGroupIndexes: {},
      metPreconditions: {},
      preAppliedStatSkillIds: passiveSkillState.skillIds,
      randomProfiles,
      skillActivationRolls,
      activationHistory: [],
    },
    rival: {
      pressuredByIds: [],
      pressureTargetId: null,
    },
    traffic: {
      frontTrafficLevel: 0,
      sideTrafficLevel: 0,
      crowdDensity: 0,
      frontRivalCount: 0,
      sideRivalCount: 0,
      innerLaneBlocked: false,
      outerLaneBlocked: false,
      escapeRouteAvailable: true,
      boxedIn: false,
      frontBlockSpeedCapFactor: 1,
    },
  };
}

function buildSkillActivationRolls(
  skillIds: string[],
  baseWit: number,
  catalogSkills: SelectableSkill[],
  globalSkillById: Map<string, (typeof globalSkills)[number]>,
  seed: string,
  runnerId: string,
) {
  const fixtureSkillById = new Map(catalogSkills.map((skill) => [skill.id, skill]));

  return Object.fromEntries(skillIds.flatMap((skillId) => {
    const fixtureSkill = fixtureSkillById.get(skillId) as (SelectableSkill & { tags?: string[] }) | undefined;
    const globalSkill = globalSkillById.get(skillId);
    const isPassive = fixtureSkill?.tags?.includes("green")
      || (globalSkill !== undefined && !requiresWitCheck(globalSkill));

    return isPassive ? [] : [[skillId, rollSeededSkillActivation(baseWit, seed, runnerId, skillId)] as const];
  }));
}

/** Each equipped skill owns its own prerace trigger-window stream. */
function buildSkillRandomProfiles(
  skillIds: string[],
  globalSkillById: Map<string, (typeof globalSkills)[number]>,
  track: Track,
  seed: string,
  runnerId: string,
) {
  const entries = skillIds.map((skillId) => {
    const globalSkill = globalSkillById.get(skillId);
    const skillRandom = createKeyedRandom(seed, runnerId, "skill-trigger-profile", skillId);
    return [skillId, globalSkill ? buildSkillRandomProfile(globalSkill, track, skillRandom) : {}] as const;
  });
  return Object.fromEntries(entries);
}

function buildSkillRandomProfile(
  skill: (typeof globalSkills)[number],
  track: Track,
  random: () => number,
): SkillRandomState {
  const expressions = skill.conditionGroups
    .flatMap((group) => [group.condition, group.precondition])
    .filter((expression): expression is string => Boolean(expression));

  const profile: SkillRandomState = {};

  if (containsToken(expressions, "random_lot")) {
    profile.randomLotRoll = random() * 100;
  }

  const phaseRandomValues = extractTokenValues(expressions, "phase_random");
  if (phaseRandomValues.length) {
    profile.phaseRandomTargets = Object.fromEntries(
      phaseRandomValues.map((value) => [value, samplePhaseDistanceRate(value, "full", random)]),
    );
  }

  const phaseFirstHalfValues = extractTokenValues(expressions, "phase_firsthalf_random");
  if (phaseFirstHalfValues.length) {
    profile.phaseFirstHalfRandomTargets = Object.fromEntries(
      phaseFirstHalfValues.map((value) => [value, samplePhaseDistanceRate(value, "firstHalf", random)]),
    );
  }

  const phaseLaterHalfValues = extractTokenValues(expressions, "phase_laterhalf_random");
  if (phaseLaterHalfValues.length) {
    profile.phaseLaterHalfRandomTargets = Object.fromEntries(
      phaseLaterHalfValues.map((value) => [value, samplePhaseDistanceRate(value, "laterHalf", random)]),
    );
  }

  const afterRandomThresholds = extractTokenValues(expressions, "distance_rate_after_random");
  if (afterRandomThresholds.length) {
    profile.distanceRateAfterRandomTargets = Object.fromEntries(
      afterRandomThresholds.map((value) => [value, sampleRange(value, 100, random)]),
    );
  }

  const geometry = getCourseSkillGeometry(track);
  const straights = geometry?.straights.map(s => ({ ...s, kind: "straight" as const }))
    ?? track.segments.filter(segment => segment.kind === "straight");
  const corners = geometry?.corners.map(s => ({ ...s, kind: "corner" as const }))
    ?? track.segments.filter(segment => segment.kind === "corner");
  if (containsToken(expressions, "straight_random")) {
    profile.straightRandom = sampleSegmentTarget(straights, random);
  }
  if (containsToken(expressions, "all_corner_random")) {
    // GameTora documents four independently selected corner points; keep all
    // for cooldown repeats and use first eligible crossing chronologically.
    profile.allCornerRandomTargets = Array.from({ length: 4 }, () => sampleSegmentTarget(corners, random))
      .filter((target): target is NonNullable<typeof target> => target !== undefined)
      .sort((a,b)=>a.targetMeters-b.targetMeters);
    profile.allCornerRandom = profile.allCornerRandomTargets[0];
  }
  if (containsToken(expressions, "corner_random") && geometry) {
    const allowedIndices = extractTokenValues(expressions, "corner_random");
    profile.cornerRandom = sampleIndexedSegmentTarget(
      geometry.corners.map(corner => ({ segment: { ...corner, kind: "corner" as const }, index: corner.number }))
        .filter(({ index }) => allowedIndices.length === 0 || allowedIndices.includes(index))
        .filter((entry, index, all) => !all.slice(index + 1).some(e => e.index === entry.index)),
      random,
    );
  }
  if (containsToken(expressions, "last_straight_random")) {
    const lastStraight = geometry ? straights.slice(-1) : track.segments.filter(segment => segment.tags?.includes("finalStraight"));
    profile.lastStraightRandom = sampleSegmentTarget(lastStraight.length ? lastStraight : straights.slice(-1), random);
  }
  if (containsToken(expressions, "is_finalcorner_random")) {
    profile.finalCornerRandom = sampleSegmentTarget(
      track.segments.filter((segment) => segment.tags?.includes("finalCorner")),
      random,
    );
  }
  if (containsToken(expressions, "up_slope_random")) {
    profile.upSlopeRandom = sampleSegmentTarget(
      track.segments.filter((segment) => segment.slope === "uphill"),
      random,
    );
  }
  if (containsToken(expressions, "down_slope_random")) {
    profile.downSlopeRandom = sampleSegmentTarget(
      track.segments.filter((segment) => segment.slope === "downhill"),
      random,
    );
  }

  return profile;
}

function containsToken(expressions: string[], token: string) {
  return expressions.some(expression => expression.split(/[&@]/).some(part => part.trim().startsWith(token + "==")));
}

function extractTokenValues(expressions: string[], token: string) {
  const values = new Set<number>();
  const pattern = new RegExp(`(?:^|[&@])${token}==(-?\\d+(?:\\.\\d+)?)`, "g");

  for (const expression of expressions) {
    for (const match of expression.matchAll(pattern)) {
      values.add(Number(match[1]));
    }
  }

  return [...values];
}

function samplePhaseDistanceRate(
  phaseValue: number,
  portion: "full" | "firstHalf" | "laterHalf",
  random: () => number,
) {
  const bounds = getPhaseBounds(phaseValue);

  if (!bounds) {
    return 0;
  }

  const midpoint = (bounds.start + bounds.end) / 2;
  if (portion === "firstHalf") {
    return sampleRange(bounds.start, midpoint, random);
  }
  if (portion === "laterHalf") {
    return sampleRange(midpoint, bounds.end, random);
  }

  return sampleRange(bounds.start, bounds.end, random);
}

function getPhaseBounds(phaseValue: number) {
  switch (phaseValue) {
    case 0:
      return { start: 0, end: 100 * 4 / 24 };
    case 1:
      return { start: 100 * 4 / 24, end: 100 * 16 / 24 };
    case 2:
      return { start: 100 * 16 / 24, end: 100 * 20 / 24 };
    case 3:
      return { start: 100 * 20 / 24, end: 100 };
    default:
      return null;
  }
}

function sampleRange(start: number, end: number, random: () => number) {
  const low = Math.min(start, end);
  const high = Math.max(start, end);
  return low + (high - low) * random();
}

function sampleSegmentTarget(segments: Track["segments"], random: () => number) {
  if (!segments.length) {
    return undefined;
  }

  const segment = segments[Math.floor(random() * segments.length)] ?? segments[0];
  return {
    segmentStartMeters: segment.startMeters,
    segmentEndMeters: segment.endMeters,
    targetMeters: sampleRange(segment.startMeters, segment.endMeters, random),
  };
}

function sampleIndexedSegmentTarget(
  segments: Array<{ segment: Track["segments"][number]; index: number }>,
  random: () => number,
) {
  if (!segments.length) {
    return undefined;
  }

  const selected = segments[Math.floor(random() * segments.length)] ?? segments[0];
  return {
    index: selected.index,
    segmentStartMeters: selected.segment.startMeters,
    segmentEndMeters: selected.segment.endMeters,
    targetMeters: sampleRange(selected.segment.startMeters, selected.segment.endMeters, random),
  };
}

export function getRaceStandings(runners: RuntimeRunner[]): StandingSnapshot[] {
  return [...runners]
    .sort((left, right) =>
      right.distanceMeters - left.distanceMeters
      || (left.startOrder ?? 0) - (right.startOrder ?? 0)
      || left.build.id.localeCompare(right.build.id),
    )
    .map((runner, index) => ({
      runner,
      order: index + 1,
    }));
}

export function getRunnerNeighbors(
  standings: StandingSnapshot[],
  order: number,
  runner: RuntimeRunner,
): RunnerNeighbors {
  const ahead = standings[order - 2]?.runner;
  const behind = standings[order]?.runner;
  const bashinDiffInfront = ahead ? Math.max((ahead.distanceMeters - runner.distanceMeters) / 2.5, 0) : null;
  const bashinDiffBehind = behind ? Math.max((runner.distanceMeters - behind.distanceMeters) / 2.5, 0) : null;
  const laneGapAhead = ahead ? Math.abs(ahead.spatial.lane - runner.spatial.lane) : null;
  const laneGapBehind = behind ? Math.abs(behind.spatial.lane - runner.spatial.lane) : null;
  const horseLane = 1 / 18;
  const infrontNearLane =
    bashinDiffInfront !== null && bashinDiffInfront <= 1 && laneGapAhead !== null && laneGapAhead <= 2 * horseLane;
  const behindNearLane =
    bashinDiffBehind !== null && bashinDiffBehind <= 1 && laneGapBehind !== null && laneGapBehind <= 2 * horseLane;
  const behindNearLaneSet1 = behindNearLane && runner.spatial.lane < 0.18;
  const nearCount = standings.filter(
    (candidate) => candidate.runner !== runner && Math.abs(candidate.runner.distanceMeters - runner.distanceMeters) <= 2.5,
  ).length;

  return {
    aheadRunner: ahead,
    behindRunner: behind,
    bashinDiffInfront,
    bashinDiffBehind,
    nearCount,
    infrontNearLane,
    behindNearLane,
    behindNearLaneSet1,
    blockedFront: ahead !== undefined
      && ahead.distanceMeters > runner.distanceMeters
      && ahead.distanceMeters - runner.distanceMeters < 2
      && laneGapAhead !== null
      && laneGapAhead <= (1 - 0.6 * (ahead.distanceMeters - runner.distanceMeters) / 2) * 0.75 * horseLane,
    blockedSide: (laneGapAhead !== null && laneGapAhead < 2 * horseLane && bashinDiffInfront !== null && bashinDiffInfront * 2.5 < 1.05)
      || (laneGapBehind !== null && laneGapBehind < 2 * horseLane && bashinDiffBehind !== null && bashinDiffBehind * 2.5 < 1.05),
  };
}

export function applyRunnerSpatialSnapshot(
  runner: RuntimeRunner,
  order: number,
  neighbors: RunnerNeighbors,
  traffic: TrafficSnapshot,
  tickSeconds: number,
) {
  const changeOrder = order - runner.spatial.lastOrder;

  runner.spatial.blockedFront = neighbors.blockedFront;
  runner.spatial.blockedFrontSeconds = neighbors.blockedFront
    ? runner.spatial.blockedFrontSeconds + tickSeconds
    : 0;
  runner.spatial.blockedSide = neighbors.blockedSide;
  runner.spatial.blockedSideSeconds = neighbors.blockedSide
    ? runner.spatial.blockedSideSeconds + tickSeconds
    : 0;
  runner.spatial.nearCount = neighbors.nearCount;
  runner.spatial.infrontNearLaneTime = neighbors.infrontNearLane
    ? runner.spatial.infrontNearLaneTime + tickSeconds
    : 0;
  runner.spatial.behindNearLaneTime = neighbors.behindNearLane
    ? runner.spatial.behindNearLaneTime + tickSeconds
    : 0;
  runner.spatial.behindNearLaneTimeSet1 = neighbors.behindNearLaneSet1
    ? runner.spatial.behindNearLaneTimeSet1 + tickSeconds
    : 0;
  runner.spatial.bashinDiffInfront = neighbors.bashinDiffInfront;
  runner.spatial.bashinDiffBehind = neighbors.bashinDiffBehind;
  runner.spatial.changeOrderHistory = [...runner.spatial.changeOrderHistory.slice(-7), changeOrder];
  runner.traffic.frontTrafficLevel = traffic.frontTrafficLevel;
  runner.traffic.sideTrafficLevel = traffic.sideTrafficLevel;
  runner.traffic.crowdDensity = traffic.crowdDensity;
  runner.traffic.frontRivalCount = traffic.frontRivalCount;
  runner.traffic.sideRivalCount = traffic.sideRivalCount;
  runner.traffic.innerLaneBlocked = traffic.innerLaneBlocked;
  runner.traffic.outerLaneBlocked = traffic.outerLaneBlocked;
  runner.traffic.escapeRouteAvailable = traffic.escapeRouteAvailable;
  runner.traffic.boxedIn = traffic.boxedIn;
  runner.traffic.frontBlockSpeedCapFactor = traffic.frontBlockSpeedCapFactor;

  if (changeOrder < 0) {
    runner.spatial.overtakeCount += Math.abs(changeOrder);
  }

  return changeOrder;
}

export function snapshotRunnerState(
  runner: RuntimeRunner,
  track: Track,
  phase: RacePhase,
): RunnerTick {
  return {
    runnerId: runner.build.id,
    distanceMeters: round(Math.min(runner.distanceMeters, track.distanceMeters)),
    speed: round(runner.speed + runner.activeEffects.reduce((sum, effect) => sum + effect.currentSpeed, 0)),
    targetSpeed: round(runner.targetSpeed),
    stamina: round(runner.stamina),
    phase,
  };
}

export function mergeStats(base: StatBlock, modifier: Partial<StatBlock>): StatBlock {
  return {
    speed: clampFinalStat(base.speed + (modifier.speed ?? 0)),
    stamina: clampFinalStat(base.stamina + (modifier.stamina ?? 0)),
    power: clampFinalStat(base.power + (modifier.power ?? 0)),
    guts: clampFinalStat(base.guts + (modifier.guts ?? 0)),
    wit: clampFinalStat(base.wit + (modifier.wit ?? 0)),
  };
}

function clampFinalStat(value: number) {
  return Math.min(Math.max(value, 1), 2000);
}

function applyPassiveGlobalSkillStats(
  skillIds: string[],
  adjustedStats: StatBlock,
  globalSkillById: Map<string, (typeof globalSkills)[number]>,
  contextForSkill: (skillId: string) => GlobalSkillContext,
  skillActivationRolls: Record<string, SkillActivationRoll>,
) {
  return skillIds.reduce((state, skillId) => {
    const skill = globalSkillById.get(skillId);

    if (!skill || !canModelGlobalSkill(skill) || skillActivationRolls[skillId]?.passed === false) {
      return state;
    }

    const activation = resolveGlobalSkillActivation(skill, contextForSkill(skillId));

    if (!activation || activation.durationSeconds > 0) {
      return state;
    }

    if (!hasStatModifier(activation.effects.stats) && !activation.effects.visibility && !activation.effects.runaway) {
      return state;
    }

    return {
      stats: mergeStats(state.stats, activation.effects.stats),
      skillIds: new Set([...state.skillIds, skillId]),
      visibility: state.visibility + activation.effects.visibility,
      runaway: state.runaway || activation.effects.runaway,
    };
  }, { stats: adjustedStats, skillIds: new Set<string>(), visibility: 0, runaway: false });
}

function hasStatModifier(stats: Partial<StatBlock>) {
  return Object.values(stats).some((value) => value !== undefined && value !== 0);
}

function resolveStartDelayEffects(
  skillIds: string[],
  globalSkillById: Map<string, (typeof globalSkills)[number]>,
  contextForSkill: (skillId: string) => GlobalSkillContext,
  skillActivationRolls: Record<string, SkillActivationRoll>,
) {
  return skillIds.reduce((result, skillId) => {
    const skill = globalSkillById.get(skillId);
    if (!skill || !canModelGlobalSkill(skill) || skillActivationRolls[skillId]?.passed === false) return result;

    const activation = resolveGlobalSkillActivation(skill, contextForSkill(skillId));
    if (!activation) return result;
    return {
      multiplier: result.multiplier * activation.effects.startDelayMultiplier,
      fixedSeconds: activation.effects.fixedStartDelaySeconds ?? result.fixedSeconds,
    };
  }, { multiplier: 1, fixedSeconds: undefined as number | undefined });
}

function resolveRushProbabilityModifier(
  skillIds: string[],
  globalSkillById: Map<string, (typeof globalSkills)[number]>,
  contextForSkill: (skillId: string) => GlobalSkillContext,
  skillActivationRolls: Record<string, SkillActivationRoll>,
) {
  return skillIds.reduce((modifier, skillId) => {
    const skill = globalSkillById.get(skillId);
    if (!skill || !canModelGlobalSkill(skill) || skillActivationRolls[skillId]?.passed === false) return modifier;
    return modifier + (resolveGlobalSkillActivation(skill, contextForSkill(skillId))?.effects.rushProbabilityModifier ?? 0);
  }, 0);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function resetRivalState(runners: RuntimeRunner[]) {
  for (const runner of runners) {
    runner.rival.pressuredByIds = [];
    runner.rival.pressureTargetId = null;
  }
}
/** V3 race-engine snapshot. */
