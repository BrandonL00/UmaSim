import type { Skill } from "../skills/types";
import type { RaceCatalog, RaceResult, RaceSetup } from "./engines/v1/types";
import {
  simulateRace as simulateV1Race,
  simulationTickSeconds as v1TickSeconds,
  type SimulateRaceOptions,
} from "./engines/v1/simulateRace";
import { calculateSkillActivationChance as calculateV1SkillActivationChance } from "./engines/v1/skillActivation";
import {
  canModelGlobalSkill as canModelV1GlobalSkill,
  getGlobalSkillModelingReport as getV1GlobalSkillModelingReport,
} from "./engines/v1/globalSkillModel";
import {
  simulateRaceBatch as simulateV1Batch,
  simulateRaceBatchWithProgress as simulateV1BatchWithProgress,
  replayBatchRun as replayV1BatchRun,
  createRaceBatchLogDocument as createV1RaceBatchLogDocument,
  type BatchCatalog,
  type BatchSimulationOptions,
} from "./engines/v1/simulateRaceBatch";
import {
  simulateRace as simulateV2Race,
  simulationTickSeconds as v2TickSeconds,
} from "./engines/v2/simulateRace";
import { calculateSkillActivationChance as calculateV2SkillActivationChance } from "./engines/v2/skillActivation";
import {
  canModelGlobalSkill as canModelV2GlobalSkill,
  getGlobalSkillModelingReport as getV2GlobalSkillModelingReport,
} from "./engines/v2/globalSkillModel";
import {
  simulateRaceBatch as simulateV2Batch,
  simulateRaceBatchWithProgress as simulateV2BatchWithProgress,
  replayBatchRun as replayV2BatchRun,
  createRaceBatchLogDocument as createV2RaceBatchLogDocument,
} from "./engines/v2/simulateRaceBatch";
import {
  simulateRace as simulateV3Race,
  simulationTickSeconds as v3TickSeconds,
} from "./engines/v3/simulateRace";
import { calculateSkillActivationChance as calculateV3SkillActivationChance } from "./engines/v3/skillActivation";
import {
  canModelGlobalSkill as canModelV3GlobalSkill,
  getGlobalSkillModelingReport as getV3GlobalSkillModelingReport,
} from "./engines/v3/globalSkillModel";
import {
  simulateRaceBatch as simulateV3Batch,
  simulateRaceBatchWithProgress as simulateV3BatchWithProgress,
  replayBatchRun as replayV3BatchRun,
  createRaceBatchLogDocument as createV3RaceBatchLogDocument,
} from "./engines/v3/simulateRaceBatch";
import {
  simulateRace as simulateV4Race,
  simulationTickSeconds as v4TickSeconds,
} from "./engines/v4/simulateRace";
import { calculateSkillActivationChance as calculateV4SkillActivationChance } from "./engines/v4/skillActivation";
import {
  canModelGlobalSkill as canModelV4GlobalSkill,
  getGlobalSkillModelingReport as getV4GlobalSkillModelingReport,
} from "./engines/v4/globalSkillModel";
import {
  simulateRaceBatch as simulateV4Batch,
  simulateRaceBatchWithProgress as simulateV4BatchWithProgress,
  replayBatchRun as replayV4BatchRun,
  createRaceBatchLogDocument as createV4RaceBatchLogDocument,
} from "./engines/v4/simulateRaceBatch";
import { configuredRaceEngineId, type RaceEngineId } from "../../config/raceEngine";

export type { RaceEngineId } from "../../config/raceEngine";

export type RaceEngine = {
  id: RaceEngineId;
  simulationTickSeconds: number;
  simulateRace: (setup: RaceSetup, catalog: RaceCatalog & { skills: Skill[] }, options?: SimulateRaceOptions) => RaceResult;
  simulateRaceBatch: typeof simulateV1Batch;
  simulateRaceBatchWithProgress: typeof simulateV1BatchWithProgress;
  replayBatchRun: typeof replayV1BatchRun;
  createRaceBatchLogDocument: typeof createV1RaceBatchLogDocument;
  calculateSkillActivationChance: typeof calculateV1SkillActivationChance;
  canModelGlobalSkill: typeof canModelV1GlobalSkill;
  getGlobalSkillModelingReport: typeof getV1GlobalSkillModelingReport;
};

const engines: Record<RaceEngineId, RaceEngine> = {
  v1: {
    id: "v1",
    simulationTickSeconds: v1TickSeconds,
    simulateRace: simulateV1Race,
    simulateRaceBatch: simulateV1Batch,
    simulateRaceBatchWithProgress: simulateV1BatchWithProgress,
    replayBatchRun: replayV1BatchRun,
    createRaceBatchLogDocument: createV1RaceBatchLogDocument,
    calculateSkillActivationChance: calculateV1SkillActivationChance,
    canModelGlobalSkill: canModelV1GlobalSkill,
    getGlobalSkillModelingReport: getV1GlobalSkillModelingReport,
  },
  v2: {
    id: "v2",
    simulationTickSeconds: v2TickSeconds,
    simulateRace: simulateV2Race,
    simulateRaceBatch: simulateV2Batch,
    simulateRaceBatchWithProgress: simulateV2BatchWithProgress,
    replayBatchRun: replayV2BatchRun,
    createRaceBatchLogDocument: createV2RaceBatchLogDocument,
    calculateSkillActivationChance: calculateV2SkillActivationChance,
    canModelGlobalSkill: canModelV2GlobalSkill,
    getGlobalSkillModelingReport: getV2GlobalSkillModelingReport,
  },
  v3: {
    id: "v3",
    simulationTickSeconds: v3TickSeconds,
    simulateRace: simulateV3Race,
    simulateRaceBatch: simulateV3Batch,
    simulateRaceBatchWithProgress: simulateV3BatchWithProgress,
    replayBatchRun: replayV3BatchRun,
    createRaceBatchLogDocument: createV3RaceBatchLogDocument,
    calculateSkillActivationChance: calculateV3SkillActivationChance,
    canModelGlobalSkill: canModelV3GlobalSkill,
    getGlobalSkillModelingReport: getV3GlobalSkillModelingReport,
  },
  v4: {
    id: "v4",
    simulationTickSeconds: v4TickSeconds,
    simulateRace: simulateV4Race,
    simulateRaceBatch: simulateV4Batch,
    simulateRaceBatchWithProgress: simulateV4BatchWithProgress,
    replayBatchRun: replayV4BatchRun,
    createRaceBatchLogDocument: createV4RaceBatchLogDocument,
    calculateSkillActivationChance: calculateV4SkillActivationChance,
    canModelGlobalSkill: canModelV4GlobalSkill,
    getGlobalSkillModelingReport: getV4GlobalSkillModelingReport,
  },
};

export function getRaceEngine(engineId: RaceEngineId): RaceEngine {
  return engines[engineId];
}

export const defaultRaceEngine = getRaceEngine(configuredRaceEngineId);

export type { BatchCatalog, BatchSimulationOptions, SimulateRaceOptions };
