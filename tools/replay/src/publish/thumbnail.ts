// The replay's thumbnail: the map's minimap, drawn at the map's proportions in a
// box of 256 pixels, with a dot in each team's colour where its first unit (its
// commander) stands at the start. Cheap and needs no GPU and no engine: the
// minimap is in the map's SMF, the start positions in the recording's first frames.
import type { RgbaImage } from "../../../../renderer/ts/assets/src/index.ts";
import { encodePng } from "../common/png.ts";
import { fitIn, resample, type Size } from "../common/resample.ts";

export const THUMBNAIL_SIZE = 256;

export interface StartPosition {
  x: number; // in the map's units (elmos)
  z: number;
  colour: [number, number, number]; // 0..255
}

/** Size of the thumbnail of a map `width` by `height` (any unit): the longer side is THUMBNAIL_SIZE. */
export function thumbnailSize(width: number, height: number): Size {
  return fitIn(width, height, { width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE });
}

function dot(
  rgb: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  p: StartPosition,
) {
  const radius = 5;
  for (let y = Math.max(0, cy - radius); y <= Math.min(height - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(width - 1, cx + radius); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > radius) continue;
      const colour = d > radius - 1.5 ? [0, 0, 0] : p.colour; // a dark rim
      rgb.set(colour, (y * width + x) * 3);
    }
  }
}

/** The PNG: `minimap` (any size) at the map's proportions, the start positions drawn on it. */
export function drawThumbnail(
  minimap: RgbaImage,
  mapWidth: number,
  mapHeight: number,
  starts: StartPosition[],
): Buffer {
  const { width, height } = thumbnailSize(mapWidth, mapHeight);
  const rgb = resample(minimap, width, height);
  for (const p of starts) {
    dot(
      rgb,
      width,
      height,
      Math.round((p.x / mapWidth) * width),
      Math.round((p.z / mapHeight) * height),
      p,
    );
  }
  return encodePng({ width, height, data: rgb }, { channels: 3, level: 9 });
}
