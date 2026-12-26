import { describe, expect, it } from "vitest";
import { parseScreenshotText, screenshotDraftJson, screenshotDraftMissing, screenshotAptitudes, screenshotRankChoices } from "../data/screenshotImport";
import { parseHarvestedUmaJsonWithReport } from "../data/umaImport";
import { characterTemplates, matchExactCharacterOutfit } from "../data/characters";

describe("screenshot import", () => {
  it("offers both exact catalog ranks for an uncertain circle without choosing", () => {
    expect(screenshotRankChoices("Medium Straightaways ©")).toEqual(expect.arrayContaining(["Medium Straightaways ○","Medium Straightaways ◎"]));
    expect(screenshotRankChoices("Corner Adept")).toEqual(["Corner Adept ○"]);
    expect(screenshotRankChoices("Unrelated fake skill C")).toEqual([]);
    expect(screenshotRankChoices("Tokyo Racecourse O°")).toEqual(expect.arrayContaining(["Tokyo Racecourse ○","Tokyo Racecourse ◎"]));
    expect(screenshotRankChoices("End Closer Savvy ©)")).toEqual(expect.arrayContaining(["End Closer Savvy ○","End Closer Savvy ◎"]));
    expect(screenshotRankChoices("Pace Chaser Corners CT")).toEqual(expect.arrayContaining(["Pace Chaser Corners ○","Pace Chaser Corners ◎"]));
  });
  it("parses explicit numbers and labels without guessing missing values", () => {
    const draft = parseScreenshotText("Character: Taiki Shuttle\nOutfit: camping\nSpeed: 1347\nStamina 768 Power 1225 Guts 1222 Wit 955\nTurf A Dirt G\nSprint E Mile C Medium S Long A\nFront Runner A Pace Chaser B Late Surger C End Closer G\nUnique skill level: 4\nSkill: Swinging Maestro");
    expect(draft.stats).toEqual({ speed:"1347", stamina:"768", power:"1225", guts:"1222", wit:"955" });
    expect(draft.character).toBe("Taiki Shuttle");
    expect(draft.variant).toBe("camping");
    expect(draft.aptitudes.medium).toBe("S");
    expect(draft.skills).toBe("Swinging Maestro");
    expect(screenshotDraftMissing(draft)).toEqual(["Build name", "Strategy"]);
  });
  it("parses only a complete stat row after the correct headers", () => {
    expect(parseScreenshotText("Speed Stamina Power Guts Wit\nS A A B A\n1347 768 1225 1222 955").stats.wit).toBe("955");
    expect(parseScreenshotText("999 888 777 666 555").stats.speed).toBe("");
    expect(parseScreenshotText("Speed Stamina Power Guts Wit\n1 2 3 4").stats.speed).toBe("");
  });
  it("discards conflicting, out-of-range and unlabeled values", () => {
    const draft = parseScreenshotText("Speed 1000\nSpeed 1200\nPower 3000\nWit 42 55\nTurf A\nTurf G\nUnique skill level: 7\nUnknown Skill");
    expect(draft.stats.speed).toBe("");
    expect(draft.stats.power).toBe("");
    expect(draft.stats.wit).toBe("");
    expect(draft.aptitudes.turf).toBe("");
    expect(draft.uniqueSkillLevel).toBe("");
    expect(draft.skills).toBe("");
    expect(() => screenshotDraftJson(draft)).toThrow();
  });
  it("retains screenshot-confirmed unknown names without fuzzy-matching a conflicting catalog alias", () => {
    const draft = parseScreenshotText("Character: Taiki Shuttle\nVariant: camping\nSpeed 1000\nStamina 800\nPower 900\nGuts 500\nWit 700");
    draft.buildName = "OCR unmapped fixture"; draft.strategy = "pace"; draft.uniqueSkillLevel = "3";
    for (const key of screenshotAptitudes) draft.aptitudes[key] = "A";
    draft.skills = "Focus\nBurning Spirit SPD\nRadiant Star\nEarth's Blessing";
    const raw = screenshotDraftJson(draft);
    expect(JSON.parse(raw).skills).toEqual(["Focus","Burning Spirit SPD"]);
    expect(JSON.parse(raw).unmappedSkillNames).toEqual(["Radiant Star","Earth's Blessing"]);
    const result = parseHarvestedUmaJsonWithReport(raw);
    expect(result.runners[0].unmappedSkillNames).toEqual(["Radiant Star","Earth's Blessing"]);
    expect(result.runners[0].skillIds).not.toContain("gt-202091");
    expect(result.runners[0].skillIds).toContain("gt-210011");
    expect(result.warnings).toContainEqual(expect.objectContaining({skillName:"Burning Spirit SPD",retained:true}));
  });
  it("saves every uniquely identified catalog outfit directly, without re-asking", () => {
    const draft = parseScreenshotText("Speed 1000\nStamina 800\nPower 900\nGuts 500\nWit 700");
    draft.buildName = "Exact card regression"; draft.strategy = "pace"; draft.uniqueSkillLevel = "3";
    for (const key of screenshotAptitudes) draft.aptitudes[key] = "A";
    for (const card of characterTemplates) {
      for (const variant of new Set([card.outfitTitle, card.variant ?? card.outfitTitle])) {
        draft.character = card.name;
        draft.variant = variant;
        const result = parseHarvestedUmaJsonWithReport(screenshotDraftJson(draft));
        expect(result.runners[0].cardId, `${card.name} ${variant}`).toBe(card.cardId);
      }
    }
    expect(matchExactCharacterOutfit("Gold Ship", "made-up outfit")).toBeNull();
    expect(matchExactCharacterOutfit("Gold Ship", "")).toBeNull();
  });
  it("requires explicit complete fields, then delegates to existing import validation", () => {
    const draft = parseScreenshotText("Character: Taiki Shuttle\nVariant: camping\nSpeed 1000\nStamina 800\nPower 900\nGuts 500\nWit 700");
    draft.buildName = "OCR fixture";
    draft.strategy = "pace";
    draft.uniqueSkillLevel = "3";
    for (const key of screenshotAptitudes) draft.aptitudes[key] = "A";
    draft.skills = "Swinging Maestro\nSwinging Maestro\n";
    const raw = screenshotDraftJson(draft);
    const result = parseHarvestedUmaJsonWithReport(raw);
    expect(result.runners[0].stats.speed).toBe(1000);
    expect(result.runners[0].buildName).toBe("OCR fixture");
    expect(JSON.parse(raw).skills).toEqual(["Swinging Maestro"]);
  });
});

import { mergeScreenshotDraft, matchScreenshotCard, resemblesDetailsScreenshot } from "../data/screenshotImport";
it("matches exact card identity without fuzzy guesses", () => {
  expect(matchScreenshotCard("[Crane's Ambition]\nKitasan Black")).toEqual({character:"Kitasan Black",variant:"new_year"});
  expect(matchScreenshotCard("Kitasan Black")).toBeNull();
});
it("combines same-build skill captures and preserves manual fields; refuses conflicts", () => {
  const first = parseScreenshotText("Speed 1347\nSkill: Focus");
  first.buildName = "Reviewed";
  const second = parseScreenshotText("Speed 1347\nPower 1225\nSkill: Focus\nSkill: Final Push");
  const merged = mergeScreenshotDraft(first, second);
  expect(merged.conflicts).toEqual([]);
  expect(merged.draft.skills).toBe("Focus\nFinal Push");
  expect(merged.draft.buildName).toBe("Reviewed");
  const conflict = mergeScreenshotDraft(first, parseScreenshotText("Speed 1000\nSkill: Final Push"));
  expect(conflict.conflicts).toEqual(["speed"]);
  expect(conflict.draft).toEqual(first);
});

it("accepts a garbled details title only alongside independent layout labels", () => {
  const screenshot = "Umamusume lt\n& Speed\n© Stamina\nLa Power\n& Guts\nTrack\nDistance\nMediumS\nStyle\nFocus\nLvl 4";
  expect(resemblesDetailsScreenshot(screenshot)).toBe(true);
  const draft = parseScreenshotText(screenshot);
  expect(draft.skills).toBe("Focus");
  expect(draft.uniqueSkillLevel).toBe("4");
  expect(draft.aptitudes.medium).toBe("S");
  expect(parseScreenshotText("MediumS").aptitudes.medium).toBe("");
  expect(resemblesDetailsScreenshot("Umamusume lt\nSpeed\nPower\nGuts\nFocus")).toBe(false);
  expect(parseScreenshotText("Umamusume lt\nSpeed\nPower\nGuts\nFocus").skills).toBe("");
  expect(resemblesDetailsScreenshot("Track Distance Style Speed Power Guts")).toBe(false);
});
