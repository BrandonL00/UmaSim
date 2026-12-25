import {describe,expect,it} from "vitest";
import {matchSkillTile} from "../features/race-sim/import/skillRecognition";

describe("skill tile catalog matching",()=>{
  it("joins wrapped text and tolerates limited character mistakes",()=>{
    expect(matchSkillTile("Straightaway\nAcceleration",95)?.name).toBe("Straightaway Acceleration");
    expect(matchSkillTile("Protessor ot Curvature",95)?.name).toBe("Professor of Curvature");
  });
  it("requires visual evidence for ambiguous ring OCR and never guesses a negative skill",()=>{
    expect(matchSkillTile("Right-Handed ©",95)).toBeNull();
    expect(matchSkillTile("Right-Handed ©",95,undefined,false,"◎")?.name).toBe("Right-Handed ◎");
    expect(matchSkillTile("Right-Handed O",95,undefined,false,"○")?.name).toBe("Right-Handed ○");
    expect(matchSkillTile("Right-Handed ×",95)?.name).toBe("Right-Handed ×");
  });
  it("uses a confirmed rank to interpret broken-ring OCR, never a guess",()=>{
    expect(matchSkillTile("Pace Chaser Corners CT",83)).toBeNull();
    expect(matchSkillTile("Pace Chaser Corners CT",83,undefined,false,"◎")?.name).toBe("Pace Chaser Corners ◎");
    expect(matchSkillTile("Pace Chaser Corners T",83,undefined,false,"◎")?.name).toBe("Pace Chaser Corners ◎");
    expect(matchSkillTile("Pace Chaser Corners T",50,undefined,false,"◎")).toBeNull();
    expect(matchSkillTile("Pace Chaser Cornerz T",90,undefined,false,"◎")).toBeNull();
  });
  it("distinguishes owner unique from inherited unique",()=>{
    expect(matchSkillTile("Shooting for Victory! Lvl 4",95,"Shooting for Victory!",true)).toEqual({name:"Shooting for Victory!",level:"4",isOwner:true});
    expect(matchSkillTile("Shooting for Victory!",95,"Genius x Bakushin = Victory",false)?.isOwner).toBe(false);
  });
  it("preserves only exact verified unmapped display names",()=>{
    expect(matchSkillTile("Burning Spirit SPD",95)?.name).toBe("Burning Spirit SPD");
    expect(matchSkillTile("Burning Spirit WIT",95)?.name).toBe("Burning Spirit WIT");
    expect(matchSkillTile("Burning Spirit PWR",95)?.name).toBe("Burning Spirit PWR");
    expect(matchSkillTile("Radiant Star",95)?.name).toBe("Radiant Star");
    expect(matchSkillTile("Racing Spirit: Stamina",95)?.name).toBe("Racing Spirit: Stamina");
    expect(matchSkillTile("Earth’s Blessing",95)?.name).toBe("Earth's Blessing");
    expect(matchSkillTile("| Wanna Win with You",95)?.name).toBe("I Wanna Win with You");
    expect(matchSkillTile("Earth’s Blessing",84)).toBeNull();
    expect(matchSkillTile("Earth’s Blessinx",95)).toBeNull();
    expect(matchSkillTile("Burning Spir1t SPD",95)).toBeNull();
  });
  it("requires exact identity on a fallback OCR pass",()=>{
    expect(matchSkillTile("Protessor ot Curvature",95,undefined,false,undefined,true)).toBeNull();
    expect(matchSkillTile("Professor of Curvature",95,undefined,false,undefined,true)?.name).toBe("Professor of Curvature");
  });
  it("abstains for unknown or low-quality OCR",()=>{
    expect(matchSkillTile("Completely fictitious skill",99)).toBeNull();
    expect(matchSkillTile("Straightaway Adept",20)).toBeNull();
  });
});
