import type { GlobalSkill, GlobalSkillConditionGroup } from "../../../../data/skills";
import type { GroundCondition, RacePhase, RaceSeason, TrackSegment, Weather } from "./types";
import type { DistanceCategory, StatBlock, Strategy, Surface } from "../../../uma/types";
import { getGroupMechanics } from "./skillMetadata";
import { additionalActivationCap, scaleAbilityDuration, scaleAbilityValue } from "./skillScaling";

type ComparisonOperator = "==" | "!=" | ">=" | "<=" | ">" | "<";

export type GlobalSkillContext = {
  second: number;
  elapsedMs: number;
  previousDistanceMeters: number;
  distanceMeters: number;
  activatedSkillCount: number;
  baseSpeed?: number;
  basePower?: number;
  currentHp?: number;
  activatedPassiveSkillCount?: number;
  overtakesLateCorners?: number;
  uniqueLevelMultiplier?: number;
  teamStatSums?: StatBlock;
  randomValueRoll?: (skillId: string, groupIndex: number, effectIndex: number) => number;
  grade?: number;
  isDirtGrade?: boolean;
  cornerNumber?: number;
  straightFrontType?: number;
  isLastSpurtMode?: boolean;
  lastSpurtType?: 0 | 1 | 2;
  isActivateOtherSkillDetail?: boolean;
  otherCharacterAdvantageSkillTypes?: ReadonlySet<number>;
  activatedSkillCountStart?: number;
  activatedSkillCountMiddle?: number;
  activatedSkillCountEndAfter?: number;
  activatedSkillCountLaterHalf?: number;
  activatedHealSkillCount?: number;
  temptationOpponentCountBehind?: number;
  temptationOpponentCountInfront?: number;
  rushedFrontOpponentCount?: number;
  rushedPaceOpponentCount?: number;
  rushedLateOpponentCount?: number;
  rushedEndOpponentCount?: number;
  phase: RacePhase;
  segment?: TrackSegment;
  order: number;
  runnerCount: number;
  orderRate: number;
  distanceRate: number;
  distanceDiffTop?: number;
  distanceDiffRate?: number;
  remainDistance: number;
  hpPercent: number;
  strategy: Strategy;
  weather: Weather;
  season?: RaceSeason;
  popularityRank?: number;
  gateBlock?: number;
  runningStyleEqualPopularityOne?: boolean;
  sameSkillHorseCount?: number;
  temptationCount?: number;
  competeFightCount?: number;
  groundCondition: GroundCondition;
  surface: Surface;
  distanceCategory: DistanceCategory;
  isBasisDistance?: boolean;
  isFinalCornerLaterHalf?: boolean;
  hasEnteredFinalCorner?: boolean;
  isBadStart?: boolean;
  isLastStraight?: boolean;
  isBehindIn?: boolean;
  isSurrounded?: boolean;
  isTemptation?: boolean;
  isActivateAnySkill?: boolean;
  isActivateHealSkill?: boolean;
  isLastStraightSegment?: boolean;
  rotation: "clockwise" | "counterclockwise" | "straight";
  trackId?: number;
  laneType: number;
  isMoveLane: 0 | 1 | 2;
  changeOrder: number;
  changeOrderUpMiddle?: number;
  changeOrderUpEndAfter?: number;
  changeOrderUpFinalCornerAfter?: number;
  overtakeTargetTime?: number;
  overtakeTargetNoOrderUpTime?: number;
  runningStyleCountFrontOthers?: number;
  runningStyleCountPaceOthers?: number;
  runningStyleCountLateOthers?: number;
  runningStyleCountEndOthers?: number;
  runningStyleCountSame?: number;
  runningStyleCountSameRate?: number;
  orderRateIn20Continue?: boolean;
  orderRateIn50Continue?: boolean;
  orderRateIn80Continue?: boolean;
  orderRateOut20Continue?: boolean;
  orderRateOut40Continue?: boolean;
  orderRateOut50Continue?: boolean;
  orderRateOut70Continue?: boolean;
  isOvertake: boolean;
  bashinDiffInfront: number | null;
  bashinDiffBehind: number | null;
  nearCount: number;
  infrontNearLaneTime: number;
  behindNearLaneTime: number;
  behindNearLaneTimeSet1: number;
  blockedFront: boolean;
  blockedFrontSeconds: number;
  blockedSideSeconds: number;
  skillRandomState?: SkillRandomState;
};

export type RandomSegmentTarget = {
  index?: number;
  segmentStartMeters: number;
  segmentEndMeters: number;
  targetMeters: number;
};

export type SkillRandomState = {
  randomLotRoll?: number;
  phaseRandomTargets?: Partial<Record<number, number>>;
  phaseFirstHalfRandomTargets?: Partial<Record<number, number>>;
  phaseLaterHalfRandomTargets?: Partial<Record<number, number>>;
  distanceRateAfterRandomTargets?: Partial<Record<number, number>>;
  straightRandom?: RandomSegmentTarget;
  allCornerRandom?: RandomSegmentTarget;
  allCornerRandomTargets?: RandomSegmentTarget[];
  cornerRandom?: RandomSegmentTarget;
  lastStraightRandom?: RandomSegmentTarget;
  finalCornerRandom?: RandomSegmentTarget;
  upSlopeRandom?: RandomSegmentTarget;
  downSlopeRandom?: RandomSegmentTarget;
};

export type TargetedEffect = { type: number; amount: number; target: number; details: number };

export type AdditionalSkillBonus = { type: 27 | 31; amount: number; trigger: 1 | 2 | 3; cap: number };

export type ResolvedSkillEffects = {
  additionalBonuses: AdditionalSkillBonus[];
  orderGainDurationSeconds: number;
  visibility: number;
  fixedLane?: number;
  runaway: boolean;
  targeted: TargetedEffect[];
  speed: number;
  currentSpeed: number;
  naturalDecelerationCurrentSpeed: number;
  forcedRareSkillCount: number;
  acceleration: number;
  navigation: number;
  pressure: number;
  startDelayMultiplier: number;
  fixedStartDelaySeconds?: number;
  rushProbabilityModifier: number;
  staminaRecoveryRatio: number;
  opponentStaminaDrainRatio: number;
  stats: Partial<StatBlock>;
};

export type ResolvedGlobalSkill = {
  groupIndex: number;
  durationSeconds: number;
  effects: ResolvedSkillEffects;
  conditionSummary: string;
};

export type GlobalSkillModelingReport = {
  modeled: boolean;
  unsupportedConditionTokens: string[];
  unsupportedEffectTypes: number[];
  unsupportedMechanics?: string[];
  partial?: boolean;
  supportedGroupCount?: number;
  unsupportedGroupCount?: number;
};

const supportedEffectTypes = new Set([1, 2, 3, 4, 5, 6, 8, 9, 10, 13, 14, 21, 22, 27, 28, 29, 31, 32, 35, 37]);
const supportedTokens = new Set([
  "always",
  "base_speed",
  "base_power",
  "grade",
  "is_dirtgrade",
  "lastspurt",
  "straight_front_type",
  "is_activate_other_skill_detail",
  "is_other_character_activate_advantage_skill",
  "order_rate_out20_continue",
  "accumulatetime",
  "activate_count_all",
  "activate_count_end_after",
  "activate_count_heal",
  "activate_count_later_half",
  "activate_count_middle",
  "activate_count_start",
  "temptation_opponent_count_behind",
  "temptation_opponent_count_infront",
  "running_style_temptation_opponent_count_nige",
  "running_style_temptation_opponent_count_senko",
  "running_style_temptation_opponent_count_sashi",
  "running_style_temptation_opponent_count_oikomi",
  "all_corner_random",
  "bashin_diff_behind",
  "bashin_diff_infront",
  "blocked_front",
  "blocked_front_continuetime",
  "blocked_side_continuetime",
  "change_order_onetime",
  "change_order_up_end_after",
  "change_order_up_finalcorner_after",
  "change_order_up_middle",
  "corner",
  "corner_random",
  "compete_fight_count",
  "distance_rate",
  "distance_diff_rate",
  "distance_diff_top",
  "distance_diff_top_float",
  "distance_rate_after_random",
  "distance_type",
  "down_slope_random",
  "ground_condition",
  "ground_type",
  "hp_per",
  "infront_near_lane_time",
  "behind_near_lane_time",
  "behind_near_lane_time_set1",
  "is_finalcorner",
  "is_finalcorner_laterhalf",
  "is_finalcorner_random",
  "is_lastspurt",
  "is_last_straight",
  "is_last_straight_onetime",
  "is_basis_distance",
  "is_badstart",
  "is_activate_any_skill",
  "is_activate_heal_skill",
  "is_behind_in",
  "is_surrounded",
  "is_temptation",
  "is_move_lane",
  "is_overtake",
  "last_straight_random",
  "lane_type",
  "near_count",
  "order",
  "order_rate",
  "order_rate_in20_continue",
  "order_rate_in50_continue",
  "order_rate_in80_continue",
  "order_rate_out40_continue",
  "order_rate_out50_continue",
  "order_rate_out70_continue",
  "overtake_target_no_order_up_time",
  "overtake_target_time",
  "phase",
  "phase_laterhalf_random",
  "phase_firsthalf_random",
  "phase_random",
  "popularity",
  "post_number",
  "random_lot",
  "remain_distance",
  "rotation",
  "running_style",
  "running_style_count_nige_otherself",
  "running_style_count_oikomi_otherself",
  "running_style_count_same",
  "running_style_count_same_rate",
  "running_style_count_sashi_otherself",
  "running_style_count_senko_otherself",
  "running_style_equal_popularity_one",
  "same_skill_horse_count",
  "season",
  "slope",
  "straight_random",
  "track_id",
  "temptation_count",
  "up_slope_random",
  "weather",
]);

const strategyMap: Record<Strategy, number> = {
  front: 1,
  pace: 2,
  late: 3,
  end: 4,
};

const distanceTypeMap: Record<DistanceCategory, number> = {
  sprint: 1,
  mile: 2,
  medium: 3,
  long: 4,
};

const weatherMap: Record<Weather, number> = {
  sunny: 1,
  cloudy: 2,
  rainy: 3,
  snowy: 4,
};

const groundConditionMap: Record<GroundCondition, number> = {
  firm: 1,
  good: 2,
  soft: 3,
  heavy: 4,
};

const seasonMap: Record<RaceSeason, number> = {
  spring: 1,
  summer: 2,
  fall: 3,
  winter: 4,
  cherryBlossom: 5,
};

const surfaceMap: Record<Surface, number> = {
  turf: 1,
  dirt: 2,
};

const rotationMap = {
  straight: 0,
  clockwise: 1,
  counterclockwise: 2,
} as const;

const phaseMap: Record<RacePhase, number> = {
  early: 0,
  middle: 1,
  late: 2,
  lastSpurt: 3,
};

function parseToken(token: string) {
  const match = token.match(/^([a-z0-9_]+)(==|!=|>=|<=|>|<)(-?\d+(?:\.\d+)?)$/);

  if (!match) {
    return null;
  }

  return {
    field: match[1],
    operator: match[2] as ComparisonOperator,
    value: Number(match[3]),
  };
}

function compareNumber(field: string, actual: number, operator: ComparisonOperator, expected: number) {
  const tolerance = field === "remain_distance" ? 20 : field === "distance_rate" ? 3 : 0.0001;

  switch (operator) {
    case "==":
      return Math.abs(actual - expected) <= tolerance;
    case "!=":
      return Math.abs(actual - expected) > tolerance;
    case ">=":
      return actual >= expected - tolerance;
    case "<=":
      return actual <= expected + tolerance;
    case ">":
      return actual > expected + tolerance;
    case "<":
      return actual < expected - tolerance;
    default:
      return false;
  }
}

function evaluateField(field: string, operator: ComparisonOperator, value: number, context: GlobalSkillContext) {
  switch (field) {
    case "base_speed":
      return context.baseSpeed !== undefined && compareNumber(field, context.baseSpeed, operator, value);
    case "base_power":
      return context.basePower !== undefined && compareNumber(field, context.basePower, operator, value);
    case "grade":
      return context.grade !== undefined && compareNumber(field, context.grade, operator, value);
    case "is_dirtgrade":
      return context.isDirtGrade !== undefined && compareNumber(field, Number(context.isDirtGrade), operator, value);
    case "straight_front_type":
      return context.straightFrontType !== undefined && compareNumber(field, context.straightFrontType, operator, value);
    case "lastspurt":
      return context.lastSpurtType !== undefined && compareNumber(field, context.lastSpurtType, operator, value);
    case "is_activate_other_skill_detail":
      return compareNumber(field, Number(context.isActivateOtherSkillDetail ?? false), operator, value);
    case "is_other_character_activate_advantage_skill":
      return context.otherCharacterAdvantageSkillTypes !== undefined
        && (operator === "==" ? context.otherCharacterAdvantageSkillTypes.has(value) : operator === "!=" && !context.otherCharacterAdvantageSkillTypes.has(value));
    case "order_rate_out20_continue":
      return compareNumber(field, Number(context.orderRateOut20Continue ?? false), operator, value);
    case "always":
      return compareNumber(field, 1, operator, value);
    case "accumulatetime":
      return compareNumber(field, context.second, operator, value);
    case "activate_count_all":
      return compareNumber(field, context.activatedSkillCount, operator, value);
    case "activate_count_end_after":
      return compareNumber(field, context.activatedSkillCountEndAfter ?? 0, operator, value);
    case "activate_count_heal":
      return compareNumber(field, context.activatedHealSkillCount ?? 0, operator, value);
    case "activate_count_later_half":
      return compareNumber(field, context.activatedSkillCountLaterHalf ?? 0, operator, value);
    case "activate_count_middle":
      return compareNumber(field, context.activatedSkillCountMiddle ?? 0, operator, value);
    case "activate_count_start":
      return compareNumber(field, context.activatedSkillCountStart ?? 0, operator, value);
    case "temptation_opponent_count_behind":
      return compareNumber(field, context.temptationOpponentCountBehind ?? 0, operator, value);
    case "temptation_opponent_count_infront":
      return compareNumber(field, context.temptationOpponentCountInfront ?? 0, operator, value);
    case "running_style_temptation_opponent_count_nige":
      return compareNumber(field, context.rushedFrontOpponentCount ?? 0, operator, value);
    case "running_style_temptation_opponent_count_senko":
      return compareNumber(field, context.rushedPaceOpponentCount ?? 0, operator, value);
    case "running_style_temptation_opponent_count_sashi":
      return compareNumber(field, context.rushedLateOpponentCount ?? 0, operator, value);
    case "running_style_temptation_opponent_count_oikomi":
      return compareNumber(field, context.rushedEndOpponentCount ?? 0, operator, value);
    case "all_corner_random":
      return compareRandomBoolean(operator, value,
        (context.skillRandomState?.allCornerRandomTargets ?? [context.skillRandomState?.allCornerRandom])
          .some(target => isSegmentTargetActive(target, context)));
    case "corner_random": {
      const active = isSegmentTargetActive(context.skillRandomState?.cornerRandom, context);
      const cornerIndex = context.skillRandomState?.cornerRandom?.index;
      return active && cornerIndex !== undefined && compareNumber(field, cornerIndex, operator, value);
    }
    case "compete_fight_count":
      return compareNumber(field, context.competeFightCount ?? 0, operator, value);
    case "bashin_diff_behind":
      return context.bashinDiffBehind !== null && compareNumber(field, context.bashinDiffBehind, operator, value);
    case "bashin_diff_infront":
      return context.bashinDiffInfront !== null && compareNumber(field, context.bashinDiffInfront, operator, value);
    case "blocked_front":
      return compareNumber(field, context.blockedFront ? 1 : 0, operator, value);
    case "blocked_front_continuetime":
      return compareNumber(field, context.blockedFrontSeconds, operator, value);
    case "blocked_side_continuetime":
      return compareNumber(field, context.blockedSideSeconds, operator, value);
    case "change_order_onetime":
      return compareNumber(field, context.changeOrder, operator, value);
    case "change_order_up_end_after":
      return compareNumber(field, context.changeOrderUpEndAfter ?? 0, operator, value);
    case "change_order_up_finalcorner_after":
      return compareNumber(field, context.changeOrderUpFinalCornerAfter ?? 0, operator, value);
    case "change_order_up_middle":
      return compareNumber(field, context.changeOrderUpMiddle ?? 0, operator, value);
    case "corner":
      // Actual corner numbers are 1–4, not the ordinal of a split segment.
      if (context.segment?.kind !== "corner") return compareNumber(field, 0, operator, value);
      if (context.cornerNumber !== undefined) return compareNumber(field, context.cornerNumber, operator, value);
      // Only the corner/not-corner predicate is knowable on custom courses.
      return value === 0 && compareNumber(field, 1, operator, value);
    case "distance_rate":
      return compareNumber(field, context.distanceRate, operator, value);
    case "distance_diff_rate":
      return compareNumber(field, context.distanceDiffRate ?? 0, operator, value);
    case "distance_diff_top":
      return compareNumber(field, Math.floor(context.distanceDiffTop ?? 0), operator, value);
    case "distance_diff_top_float":
      return compareNumber(field, Math.round((context.distanceDiffTop ?? 0) * 10), operator, value);
    case "distance_rate_after_random": {
      const target = context.skillRandomState?.distanceRateAfterRandomTargets?.[value];
      return compareRandomDistanceTarget(operator, value, target, context);
    }
    case "distance_type":
      return compareNumber(field, distanceTypeMap[context.distanceCategory], operator, value);
    case "ground_condition":
      return compareNumber(field, groundConditionMap[context.groundCondition], operator, value);
    case "ground_type":
      return compareNumber(field, surfaceMap[context.surface], operator, value);
    case "hp_per":
      return compareNumber(field, context.hpPercent, operator, value);
    case "infront_near_lane_time":
      return compareNumber(field, context.infrontNearLaneTime, operator, value);
    case "behind_near_lane_time":
      return compareNumber(field, context.behindNearLaneTime, operator, value);
    case "behind_near_lane_time_set1":
      return compareNumber(field, context.behindNearLaneTimeSet1, operator, value);
    case "is_finalcorner":
      return compareNumber(
        field,
        context.hasEnteredFinalCorner || context.segment?.tags?.includes("finalCorner") ? 1 : 0,
        operator,
        value,
      );
    case "is_finalcorner_laterhalf":
      return compareNumber(field, context.isFinalCornerLaterHalf ? 1 : 0, operator, value);
    case "is_finalcorner_random":
      return compareRandomBoolean(operator, value, isSegmentTargetActive(context.skillRandomState?.finalCornerRandom, context));
    case "is_lastspurt":
      return context.isLastSpurtMode !== undefined && compareNumber(field, Number(context.isLastSpurtMode), operator, value);
    case "is_last_straight":
      return compareNumber(field, context.isLastStraightSegment ? 1 : 0, operator, value);
    case "is_last_straight_onetime":
      return compareNumber(field, context.isLastStraight ? 1 : 0, operator, value);
    case "is_basis_distance":
      return compareNumber(field, context.isBasisDistance ? 1 : 0, operator, value);
    case "is_badstart":
      return compareNumber(field, context.isBadStart ? 1 : 0, operator, value);
    case "is_activate_any_skill":
      return compareNumber(field, context.isActivateAnySkill ? 1 : 0, operator, value);
    case "is_activate_heal_skill":
      return compareNumber(field, context.isActivateHealSkill ? 1 : 0, operator, value);
    case "is_behind_in":
      return compareNumber(field, context.isBehindIn ? 1 : 0, operator, value);
    case "is_surrounded":
      return compareNumber(field, context.isSurrounded ? 1 : 0, operator, value);
    case "is_temptation":
      return compareNumber(field, context.isTemptation ? 1 : 0, operator, value);
    case "is_move_lane":
      return compareNumber(field, context.isMoveLane, operator, value);
    case "is_overtake":
      return compareNumber(field, context.isOvertake ? 1 : 0, operator, value);
    case "last_straight_random":
      return compareRandomBoolean(operator, value, isSegmentTargetActive(context.skillRandomState?.lastStraightRandom, context));
    case "near_count":
      return compareNumber(field, context.nearCount, operator, value);
    case "lane_type":
      return compareNumber(field, context.laneType, operator, value);
    case "order":
      return compareNumber(field, context.order, operator, value);
    case "order_rate":
      return compareNumber(field, context.order, operator, Math.round(context.runnerCount * value / 100));
    case "order_rate_in20_continue":
      return compareNumber(field, context.orderRateIn20Continue ? 1 : 0, operator, value);
    case "order_rate_in50_continue":
      return compareNumber(field, context.orderRateIn50Continue ? 1 : 0, operator, value);
    case "order_rate_in80_continue":
      return compareNumber(field, context.orderRateIn80Continue ? 1 : 0, operator, value);
    case "order_rate_out40_continue":
      return compareNumber(field, context.orderRateOut40Continue ? 1 : 0, operator, value);
    case "order_rate_out50_continue":
      return compareNumber(field, context.orderRateOut50Continue ? 1 : 0, operator, value);
    case "order_rate_out70_continue":
      return compareNumber(field, context.orderRateOut70Continue ? 1 : 0, operator, value);
    case "overtake_target_no_order_up_time":
      return compareNumber(field, context.overtakeTargetNoOrderUpTime ?? 0, operator, value);
    case "overtake_target_time":
      return compareNumber(field, context.overtakeTargetTime ?? 0, operator, value);
    case "phase":
      return compareNumber(field, phaseMap[context.phase], operator, value);
    case "phase_firsthalf_random": {
      const target = context.skillRandomState?.phaseFirstHalfRandomTargets?.[value];
      return compareRandomDistanceTarget(operator, value, target, context);
    }
    case "phase_laterhalf_random": {
      const target = context.skillRandomState?.phaseLaterHalfRandomTargets?.[value];
      return compareRandomDistanceTarget(operator, value, target, context);
    }
    case "phase_random": {
      const target = context.skillRandomState?.phaseRandomTargets?.[value];
      return compareRandomDistanceTarget(operator, value, target, context);
    }
    case "popularity":
      return context.popularityRank !== undefined
        && compareNumber(field, context.popularityRank, operator, value);
    case "post_number":
      return context.gateBlock !== undefined
        && compareNumber(field, context.gateBlock, operator, value);
    case "random_lot":
      return operator === "==" && context.skillRandomState?.randomLotRoll !== undefined
        && context.skillRandomState.randomLotRoll < value;
    case "remain_distance":
      return compareNumber(field, context.remainDistance, operator, value);
    case "rotation":
      return compareNumber(field, rotationMap[context.rotation], operator, value);
    case "running_style":
      return compareNumber(field, strategyMap[context.strategy], operator, value);
    case "running_style_count_nige_otherself":
      return compareNumber(field, context.runningStyleCountFrontOthers ?? 0, operator, value);
    case "running_style_count_senko_otherself":
      return compareNumber(field, context.runningStyleCountPaceOthers ?? 0, operator, value);
    case "running_style_count_sashi_otherself":
      return compareNumber(field, context.runningStyleCountLateOthers ?? 0, operator, value);
    case "running_style_count_oikomi_otherself":
      return compareNumber(field, context.runningStyleCountEndOthers ?? 0, operator, value);
    case "running_style_count_same":
      return compareNumber(field, context.runningStyleCountSame ?? 0, operator, value);
    case "running_style_count_same_rate":
      return compareNumber(field, context.runningStyleCountSameRate ?? 0, operator, value);
    case "running_style_equal_popularity_one":
      return compareNumber(field, context.runningStyleEqualPopularityOne ? 1 : 0, operator, value);
    case "same_skill_horse_count":
      return compareNumber(field, context.sameSkillHorseCount ?? 0, operator, value);
    case "season":
      return compareNumber(field, seasonMap[context.season ?? "spring"], operator, value);
    case "slope": {
      const slopeValue =
        context.segment?.slope === "uphill" ? 1 : context.segment?.slope === "downhill" ? 2 : 0;
      return compareNumber(field, slopeValue, operator, value);
    }
    case "straight_random":
      return compareRandomBoolean(operator, value, isSegmentTargetActive(context.skillRandomState?.straightRandom, context));
    case "track_id":
      return context.trackId !== undefined && compareNumber(field, context.trackId, operator, value);
    case "temptation_count":
      return compareNumber(field, context.temptationCount ?? 0, operator, value);
    case "up_slope_random":
      return compareRandomBoolean(operator, value, isSegmentTargetActive(context.skillRandomState?.upSlopeRandom, context));
    case "weather":
      return compareNumber(field, weatherMap[context.weather], operator, value);
    case "down_slope_random":
      return compareRandomBoolean(operator, value, isSegmentTargetActive(context.skillRandomState?.downSlopeRandom, context));
    default:
      return false;
  }
}

function compareRandomBoolean(operator: ComparisonOperator, expectedValue: number, active: boolean) {
  if (expectedValue !== 1) {
    return false;
  }

  return compareNumber("random_window", active ? 1 : 0, operator, 1);
}

function compareRandomDistanceTarget(
  operator: ComparisonOperator,
  expectedValue: number,
  targetDistanceRate: number | undefined,
  context: GlobalSkillContext,
) {
  if (operator !== "==" || targetDistanceRate === undefined) {
    return false;
  }

  return isDistanceTargetActive(targetDistanceRate, context);
}

function isDistanceTargetActive(targetDistanceRate: number, context: GlobalSkillContext) {
  const previousRate = (context.previousDistanceMeters / Math.max(context.remainDistance + context.distanceMeters, 1)) * 100;
  const currentRate = context.distanceRate;
  const low = Math.min(previousRate, currentRate);
  const high = Math.max(previousRate, currentRate);
  return targetDistanceRate >= low && targetDistanceRate <= high;
}

function isSegmentTargetActive(target: RandomSegmentTarget | undefined, context: GlobalSkillContext) {
  if (!target) {
    return false;
  }

  const low = Math.min(context.previousDistanceMeters, context.distanceMeters);
  const high = Math.max(context.previousDistanceMeters, context.distanceMeters);
  return target.targetMeters >= low && target.targetMeters <= high;
}

function getConditionExpressionTokens(expression: string | null) {
  if (!expression) {
    return [];
  }

  return expression
    .split(/[&@]/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function getUnsupportedConditionTokens(expression: string | null) {
  return getConditionExpressionTokens(expression).filter((token) => {
    const parsed = parseToken(token);
    return parsed === null || !supportedTokens.has(parsed.field);
  });
}

function supportsConditionExpression(expression: string | null) {
  return !expression || expression.split("@").some(branch => getUnsupportedConditionTokens(branch).length === 0);
}

function evaluateExpression(expression: string | null, context: GlobalSkillContext) {
  if (!expression) {
    return true;
  }

  return expression
    .split("@")
    .map((branch) => branch.trim())
    .filter(Boolean)
    .some((branch) =>
      branch
        .split("&")
        .map((token) => token.trim())
        .filter(Boolean)
        .every((token) => {
          const parsed = parseToken(token);
          return parsed ? evaluateField(parsed.field, parsed.operator, parsed.value, context) : false;
        }),
    );
}

function getUnsupportedEffectTypes(group: GlobalSkillConditionGroup) {
  return [...new Set(group.effects.filter((effect) => !supportedEffectTypes.has(effect.type)).map((effect) => effect.type))];
}

const opponentEffectTypes = new Set([8, 9, 13, 21, 31]);
const opponentTargetTypes = new Set([4, 7, 9, 10, 18, 19, 20, 21, 23]);
function getUnsupportedMechanics(skill: GlobalSkill, group: GlobalSkillConditionGroup) {
  const mechanics = getGroupMechanics(skill, group);
  const reasons: string[] = [];
  if (!mechanics) {
    if (/^\d+$/.test(skill.id) || group.effects.some(e => e.type === 13 || e.type === 21 || (opponentEffectTypes.has(e.type) && e.value < 0))) {
      reasons.push("missing effect targeting metadata");
    }
    return reasons;
  }
  const [, timeScale, effectMetadata] = mechanics;
  if (![0, 1, 2, 3, 4].includes(timeScale)) reasons.push(`time_scale=${timeScale}`);
  effectMetadata.forEach(([target, , valueScale, additionalActivation], i) => {
    if (target !== 1 && (!opponentEffectTypes.has(group.effects[i].type) || !opponentTargetTypes.has(target))) {
      reasons.push(`unmodeled target ${target} for effect ${group.effects[i].type}`);
    }
    if (![0, 1, 3, 4, 5, 6, 7, 8, 11, 14, 19].includes(valueScale)) reasons.push(`value_scale=${valueScale}`);
    if (additionalActivation && (!additionalActivationCap(additionalActivation) || target !== 1 || ![27, 31].includes(group.effects[i].type))) {
      reasons.push(`additional_activation=${additionalActivation}`);
    }
  });
  return [...new Set(reasons)];
}

function resolveEffects(skill: GlobalSkill, group: GlobalSkillConditionGroup, groupIndex: number, context: GlobalSkillContext): ResolvedSkillEffects | null {
  if (getUnsupportedMechanics(skill, group).length) return null;
  const mechanics = getGroupMechanics(skill, group);
  const resolved: ResolvedSkillEffects = {
    additionalBonuses: [],
    orderGainDurationSeconds: mechanics?.[1] === 4 ? (context.distanceMeters + context.remainDistance) / 1000 : 0,
    visibility: 0,
    runaway: false,
    targeted: [],
    speed: 0,
    currentSpeed: 0,
    naturalDecelerationCurrentSpeed: 0,
    forcedRareSkillCount: 0,
    acceleration: 0,
    navigation: 0,
    pressure: 0,
    startDelayMultiplier: 1,
    fixedStartDelaySeconds: undefined,
    rushProbabilityModifier: 0,
    staminaRecoveryRatio: 0,
    opponentStaminaDrainRatio: 0,
    stats: {},
  };

  for (const [index, effect] of group.effects.entries()) {
    if (!supportedEffectTypes.has(effect.type)) {
      return null;
    }

    const [target, details, valueScale, additional] = mechanics?.[2][index] ?? [1, 0, 0, 0];
    const scaled = scaleAbilityValue(effect.value / 10000, valueScale, {
      ...context,
      randomRoll: context.randomValueRoll?.(skill.id, groupIndex, index),
    });
    if (scaled === undefined) return null;
    if (additional) {
      resolved.additionalBonuses.push({ type: effect.type as 27 | 31, amount: scaled, trigger: additional as 1 | 2 | 3, cap: additionalActivationCap(additional) });
      continue;
    }
    if (target !== 1) {
      resolved.targeted.push({ type: effect.type, amount: scaled, target, details });
      continue;
    }

    switch (effect.type) {
      case 6:
        resolved.runaway = true;
        break;
      case 8:
        resolved.visibility += scaled;
        break;
      case 35:
        resolved.fixedLane = scaled;
        break;
      case 1:
        resolved.stats.speed = (resolved.stats.speed ?? 0) + scaled;
        break;
      case 2:
        resolved.stats.stamina = (resolved.stats.stamina ?? 0) + scaled;
        break;
      case 3:
        resolved.stats.power = (resolved.stats.power ?? 0) + scaled;
        break;
      case 4:
        resolved.stats.guts = (resolved.stats.guts ?? 0) + scaled;
        break;
      case 5:
        resolved.stats.wit = (resolved.stats.wit ?? 0) + scaled;
        break;
      case 9:
        resolved.staminaRecoveryRatio += scaled;
        break;
      case 10:
        resolved.startDelayMultiplier *= scaled;
        break;
      case 14:
        resolved.fixedStartDelaySeconds = scaled;
        break;
      case 21:
        resolved.currentSpeed += scaled;
        break;
      case 22:
        resolved.naturalDecelerationCurrentSpeed += scaled;
        break;
      case 27:
        resolved.speed += scaled;
        break;
      case 28:
        resolved.navigation += scaled;
        break;
      case 29:
        resolved.rushProbabilityModifier += effect.value / 1_000_000;
        break;
      case 31:
        resolved.acceleration += scaled;
        break;
      case 32:
        resolved.stats.speed = (resolved.stats.speed ?? 0) + scaled;
        resolved.stats.stamina = (resolved.stats.stamina ?? 0) + scaled;
        resolved.stats.power = (resolved.stats.power ?? 0) + scaled;
        resolved.stats.guts = (resolved.stats.guts ?? 0) + scaled;
        resolved.stats.wit = (resolved.stats.wit ?? 0) + scaled;
        break;
      case 37:
        resolved.forcedRareSkillCount += Math.max(0, Math.round(scaled));
        break;
      default:
        return null;
    }
  }

  return resolved;
}

export function canModelGlobalSkill(skill: GlobalSkill) {
  return getGlobalSkillModelingReport(skill).modeled;
}

/** Returns the explicit reasons a Global skill cannot be interpreted by this engine. */
export function getGlobalSkillModelingReport(skill: GlobalSkill): GlobalSkillModelingReport {
  const unsupportedConditionTokens = new Set<string>();
  const unsupportedEffectTypes = new Set<number>();
  const unsupportedMechanics = new Set<string>();
  let supportedGroupCount = 0;

  for (const group of skill.conditionGroups) {
    const conditionTokens = [
      ...getUnsupportedConditionTokens(group.condition),
      ...getUnsupportedConditionTokens(group.precondition),
    ];
    const effectTypes = getUnsupportedEffectTypes(group);
    const mechanics = getUnsupportedMechanics(skill, group);
    if (supportsConditionExpression(group.condition) && supportsConditionExpression(group.precondition)
      && effectTypes.length === 0 && mechanics.length === 0 && group.effects.length > 0) {
      supportedGroupCount++;
    }
    conditionTokens.forEach(token => unsupportedConditionTokens.add(token));
    effectTypes.forEach(type => unsupportedEffectTypes.add(type));
    mechanics.forEach(reason => unsupportedMechanics.add(reason));
  }

  const modeled = supportedGroupCount > 0;
  const unsupportedGroupCount = skill.conditionGroups.length - supportedGroupCount;
  return {
    modeled,
    partial: modeled && (unsupportedGroupCount > 0 || unsupportedConditionTokens.size > 0 || unsupportedMechanics.size > 0),
    supportedGroupCount,
    unsupportedGroupCount,
    unsupportedConditionTokens: [...unsupportedConditionTokens].sort(),
    unsupportedEffectTypes: [...unsupportedEffectTypes].sort((left, right) => left - right),
    unsupportedMechanics: [...unsupportedMechanics].sort(),
  };
}

/** Preconditions latch if met on any earlier simulation tick, independently
 * of the group's eventual activation condition. */
export function updateGlobalSkillPreconditions(skill: GlobalSkill, context: GlobalSkillContext, met: Set<number>) {
  skill.conditionGroups.forEach((group, index) => {
    if (!met.has(index) && supportsConditionExpression(group.precondition)
      && evaluateExpression(group.precondition, context)) met.add(index);
  });
}

/** The explicit detail condition denotes a second effect of the same learned
 * skill, rather than mutually-exclusive alternative strength conditions. */
export function isFollowupGroup(group: GlobalSkillConditionGroup) {
  return [group.condition, group.precondition].some(expression => expression?.includes("is_activate_other_skill_detail==1"));
}

export function resolveGlobalSkillActivation(
  skill: GlobalSkill,
  context: GlobalSkillContext,
  options: { preconditionsMet?: ReadonlySet<number>; eligibleGroupIndexes?: ReadonlySet<number> } = {},
): ResolvedGlobalSkill | null {
  for (const [groupIndex, group] of skill.conditionGroups.entries()) {
    if (options.eligibleGroupIndexes && !options.eligibleGroupIndexes.has(groupIndex)) continue;
    if (
      !supportsConditionExpression(group.condition) ||
      !supportsConditionExpression(group.precondition) ||
      !(options.preconditionsMet ? options.preconditionsMet.has(groupIndex) : evaluateExpression(group.precondition, context)) ||
      !evaluateExpression(group.condition, context)
    ) {
      continue;
    }

    const effects = resolveEffects(skill, group, groupIndex, context);
    const durationSeconds = resolveSkillDurationSeconds(skill, group, context);
    if (effects === null || durationSeconds === undefined) continue;
    return {
      groupIndex,
      durationSeconds,
      effects,
      conditionSummary: group.condition ?? group.precondition ?? "always",
    };
  }

  return null;
}

/** Resolve the first usable effect group while deliberately bypassing its activation conditions. */
export function resolveForcedGlobalSkillActivation(
  skill: GlobalSkill,
  context: GlobalSkillContext,
): ResolvedGlobalSkill | null {
  for (const [groupIndex, group] of skill.conditionGroups.entries()) {
    if (isFollowupGroup(group)) continue;
    const effects = resolveEffects(skill, group, groupIndex, context);

    if (effects === null || !group.baseTimeMs || group.baseTimeMs <= 0) {
      continue;
    }

    const durationSeconds = resolveSkillDurationSeconds(skill, group, context);
    if (durationSeconds === undefined) continue;
    return {
      groupIndex,
      durationSeconds,
      effects,
      conditionSummary: "forced activation",
    };
  }

  return null;
}

function resolveSkillDurationSeconds(skill: GlobalSkill, group: GlobalSkillConditionGroup, context: GlobalSkillContext) {
  if (!group.baseTimeMs || group.baseTimeMs <= 0) {
    return 0;
  }

  const baseSeconds = group.baseTimeMs / 10000;
  const trackDistanceMeters = context.distanceMeters + context.remainDistance;
  return scaleAbilityDuration(baseSeconds * (trackDistanceMeters / 1000), getGroupMechanics(skill, group)?.[1] ?? 0, context);
}
/** V3 race-engine snapshot. */
