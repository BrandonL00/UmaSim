import type { Strategy } from "../uma/types";

/** Skill source data is engine-neutral; engines map these values to their own race state. */
export type SkillRacePhase = "early" | "middle" | "late" | "lastSpurt";
export type SkillWeather = "sunny" | "cloudy" | "rainy" | "snowy";

export type SkillRarity = "normal" | "rare" | "unique" | "inherit";

export type SkillCondition = {
  phase?: SkillRacePhase;
  segmentKind?: "straight" | "corner";
  strategy?: Strategy[];
  weather?: SkillWeather[];
  randomChance?: number;
};

export type SkillEffect =
  | { kind: "speed"; amount: number }
  | { kind: "acceleration"; amount: number }
  | { kind: "staminaRecovery"; amount: number };

export type SkillAlternative = {
  condition: SkillCondition;
  durationSeconds: number;
  effects: SkillEffect[];
};

export type Skill = {
  id: string;
  name: string;
  rarity: SkillRarity;
  tags: string[];
  prerequisiteSkillIds?: string[];
  supersedesSkillIds?: string[];
  alternatives: SkillAlternative[];
};
