/**
 * English display names documented for Global career scenario rewards.
 * Recognition vocabulary only: no race effect, skill ID, or availability
 * is inferred here. The screenshot importer saves names that are absent
 * from its exact simulation catalog in unmappedSkillNames.
 */
export const screenshotScenarioSkillSources = [
  {
    url: "https://gametora.com/umamusume/ura-finals",
    names: [
      "Racing Spirit: Speed", "Racing Spirit: Stamina", "Racing Spirit: Power",
      "Racing Spirit: Wit", "Racing Spirit: Guts", "Racing Spirit: Mood",
      "Past My Limits",
    ],
  },
  {
    url: "https://gametora.com/umamusume/unity-cup",
    names: [
      "Ignited Spirit SPD", "Burning Spirit SPD",
      "Ignited Spirit STA", "Burning Spirit STA",
      "Ignited Spirit PWR", "Burning Spirit PWR",
      "Ignited Spirit GUTS", "Burning Spirit GUTS",
      "Ignited Spirit WIT", "Burning Spirit WIT",
    ],
  },
  {
    url: "https://gametora.com/umamusume/trackblazer",
    names: ["Glittering Star", "Radiant Star"],
  },
  {
    url: "https://gametora.com/umamusume/our-grand-concert",
    names: ["On the Way to Our Dream", "I Wanna Win with You"],
  },
  {
    url: "https://gametora.com/umamusume/grand-masters",
    names: [
      "Sun's Blessing", "Wisdom of the Sun",
      "Sea's Blessing", "Wisdom of the Sea",
      "Earth's Blessing", "Wisdom of the Earth",
    ],
  },
] as const;

export const screenshotScenarioSkillNames: readonly string[] =
  screenshotScenarioSkillSources.flatMap(source => source.names);
