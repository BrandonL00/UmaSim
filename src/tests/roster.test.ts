import { describe, expect, it } from "vitest";
import { addPersonalRunners, isTemporaryOpponentId, trimRoster } from "../domain/uma/roster";

describe("personal Uma roster priority", () => {
  const generated = ["generated-opponent-a", "field-filler-legacy", "generated-opponent-b"];
  it("replaces generated slots, never an entered personal Uma", () => {
    expect(addPersonalRunners(["owned", ...generated], ["new", "newer"], 4))
      .toEqual(["owned", generated[0], "new", "newer"]);
    expect(addPersonalRunners(["owned", "owned2"], ["new"], 2)).toEqual(["owned", "owned2"]);
  });
  it("preserves personal entries first on smaller fields", () => {
    expect(trimRoster([generated[0], "owned", generated[1], "owned2"], 2)).toEqual(["owned", "owned2"]);
  });
  it("does not duplicate a selected build on import", () => {
    expect(addPersonalRunners(["owned", generated[0]], ["owned"], 2)).toEqual(["owned", generated[0]]);
  });
  it("recognizes legacy fillers and modern generated entries only", () => {
    expect(generated.every(isTemporaryOpponentId)).toBe(true);
    expect(isTemporaryOpponentId("custom-fixture")).toBe(false);
  });
});
