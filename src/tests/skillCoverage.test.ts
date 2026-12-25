import { describe, expect, it } from "vitest";
import { skillScrollPosition } from "../features/race-sim/import/skillRecognition";

// Pixel fixtures are synthetic, not player screenshots. A fake canvas only
// exposes the read operation the scroll geometry function actually needs.
function panel(extended: boolean, padded = false) {
  const width = padded ? 1400 : 1000, height = 1800;
  const shift = padded ? 200 : 0;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const fill = (left: number, top: number, right: number, bottom: number, rgb: number[]) => {
    for (let y=top; y<bottom; y++) for (let x=left; x<right; x++) {
      const i = (y*width+x)*4;
      data.set(rgb, i);
    }
  };
  fill(20+shift,430,980+shift,470,[110,193,0]);
  // Standard rail starts at bottom + .405 * header width and has length .72w.
  // A pre-stitched image extends it past the old fixed scanner boundary.
  fill(984+shift,858,989+shift,extended?1715:1548,[119,118,139]);
  return { width, height, getContext: () => ({ getImageData: () => ({ width, height, data }) }) } as unknown as HTMLCanvasElement;
}

describe("screenshot scroll coverage", () => {
  it("recognizes the full standard viewport rail", () => {
    expect(skillScrollPosition(panel(false))).toEqual({offset:0,top:true,bottom:true});
  });
  it("shares the already validated header geometry with a padded skill panel", () => {
    expect(skillScrollPosition(panel(false,true))).toBeUndefined();
    expect(skillScrollPosition(panel(false,true), {left:220,top:430,bottom:470,width:959}))
      .toEqual({offset:0,top:true,bottom:true});
  });
  it("does not certify a stitched rail truncated by the old scan window", () => {
    expect(skillScrollPosition(panel(true))).toBeUndefined();
  });
});
