/** Locate the saturated green, five-column header in the Global details screen.
 * Scale crop geometry from its detected bounds instead of hard-coded pixels. */
export function locateStatHeader(image: ImageData) {
  const { data, width: w, height: h } = image;
  const isGreen = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const [r, g, b] = [data[i], data[i+1], data[i+2]];
    return g > 130 && g > r + 25 && g > b + 60;
  };
  const groups: { start: number; end: number }[] = [];
  let start = -1;
  for (let y = Math.floor(h * .18); y < h * .58; y++) {
    let count = 0;
    for (let x = 0; x < w; x += 4) if (isGreen(x, y)) count++;
    if (count * 4 >= w * .60) { if (start < 0) start = y; }
    else if (start >= 0) { groups.push({ start, end: y }); start = -1; }
  }
  for (const group of groups) {
    const bandHeight = group.end - group.start;
    if (bandHeight < w * .018 || bandHeight > w * .065) continue;
    const mid = Math.floor((group.start + group.end) / 2);
    let left = w, right = 0;
    for (let x = 0; x < w; x++) if (isGreen(x, mid)) { left = Math.min(left, x); right = Math.max(right, x); }
    const width = right - left;
    if (width < w * .72 || group.end + width * .085 >= h) continue;
    return { left, top: group.start, bottom: group.end, width };
  }
  return null;
}

/** Isolate numeric text at the right edge of each stat cell, avoiding ranks. */
export function statNumberCrops(source: HTMLCanvasElement, bounds: ReturnType<typeof locateStatHeader>) {
  if (!bounds) return [];
  const cell = bounds.width / 5;
  return Array.from({ length: 5 }, (_, i) => {
    const x = bounds.left + cell * (i + .40);
    const y = bounds.bottom + bounds.width * .006;
    const w = cell * .56;
    const h = bounds.width * .067;
    const crop = document.createElement("canvas");
    crop.width = Math.round(w * 3); crop.height = Math.round(h * 3);
    const context = crop.getContext("2d")!;
    context.drawImage(source, x, y, w, h, 0, 0, crop.width, crop.height);
    const pixels = context.getImageData(0, 0, crop.width, crop.height);
    for (let j = 0; j < pixels.data.length; j += 4) {
      const [r, g, b] = [pixels.data[j], pixels.data[j+1], pixels.data[j+2]];
      const darkBrown = r < 200 && g < 145 && b < 120 && r > b + 15;
      const color = darkBrown ? 0 : 255;
      pixels.data[j] = pixels.data[j+1] = pixels.data[j+2] = color;
      pixels.data[j+3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    return crop;
  });
}

/** Name/title region above the stat band; use brown text against neutral background. */
export function characterCrop(source: HTMLCanvasElement, bounds: NonNullable<ReturnType<typeof locateStatHeader>>) {
  const x = bounds.left + bounds.width * .50;
  const y = bounds.top - bounds.width * .29;
  const w = bounds.width * .44;
  const h = bounds.width * .12;
  if (y < 0) return null;
  const crop = document.createElement("canvas");
  crop.width = Math.round(w * 3); crop.height = Math.round(h * 3);
  const ctx = crop.getContext("2d")!;
  ctx.drawImage(source, x, y, w, h, 0, 0, crop.width, crop.height);
  const pixels = ctx.getImageData(0, 0, crop.width, crop.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const [r,g,b] = [pixels.data[i],pixels.data[i+1],pixels.data[i+2]];
    const c = r < 185 && g < 140 && b < 100 && r > b + 25 ? 0 : 255;
    pixels.data[i] = pixels.data[i+1] = pixels.data[i+2] = c;
    pixels.data[i+3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return crop;
}
