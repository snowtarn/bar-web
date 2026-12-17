// A picture made smaller (or larger) for a box: the size that keeps its proportions,
// and the pixels averaged over what each target pixel covers. Used for a map's
// pictures, whose minimap is square whatever the map's proportions.
import type { Image } from "./png.ts";

export interface Size {
  width: number;
  height: number;
}

/** The largest size with the proportions of `width` by `height` that fits in `box`. */
export function fitIn(width: number, height: number, box: Size): Size {
  const scale = Math.min(box.width / width, box.height / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** RGBA `image` stretched to `width` x `height`, as RGB, each target pixel the mean of those it covers. */
export function resample(image: Image, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor((y * image.height) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * image.height) / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * image.width) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * image.width) / width));
      const sum = [0, 0, 0];
      for (let sy = y0; sy < y1; sy++)
        for (let sx = x0; sx < x1; sx++)
          for (let c = 0; c < 3; c++)
            sum[c] += image.data[(sy * image.width + sx) * 4 + c] as number;
      const n = (y1 - y0) * (x1 - x0);
      for (let c = 0; c < 3; c++) out[(y * width + x) * 3 + c] = Math.round((sum[c] as number) / n);
    }
  }
  return out;
}
