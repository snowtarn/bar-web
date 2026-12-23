// The shape of the ground at large scale, for shading it (webgpu's shaders/include/ground-look.wgsl):
// on a grid over the map, how much of the sky each point sees past the ground around it (valleys
// and the feet of cliffs see less) and how far it stands above or below its surroundings.
import type { Heightmap } from "../frame/frame-uniforms.ts";

/** Heightmap vertices from one of the grid's points to the next. */
export const FORM_STEP = 4;
const DIRECTIONS = 12;
/** Grid steps at which the horizon is looked for: 32 to 640 elmos. */
const DISTANCES = [1, 2, 3, 5, 8, 13, 20];
/** Grid steps over which a point's surroundings are averaged, near and wide. */
const AROUND = [5, 16];
/** Elmos above the surroundings at which a point is half way to the highest ridge. */
const HALF_RIDGE = 30;

export interface GroundForm {
  width: number;
  height: number;
  /** Two bytes a point: the open share of the sky, then the ridge (255) or hollow (0). */
  texels: Uint8Array<ArrayBuffer>;
}

/** A grid of values, row by row. */
interface Grid {
  width: number;
  height: number;
  values: Float32Array;
}

export function groundForm(map: Heightmap): GroundForm {
  const ground = coarse(map);
  const step = FORM_STEP * map.squareSize;
  const open = blurred(openness(ground, step), 1);
  const around = AROUND.map((by) => blurred(blurred(ground, by), by).values);
  const { width, height } = ground;
  const texels = new Uint8Array(width * height * 2);
  for (let i = 0; i < width * height; i++) {
    const above = around.map((mean) => (ground.values[i] as number) - (mean[i] as number));
    const ridge = (ridged(above[0] as number) + ridged(above[1] as number)) / 2;
    texels[2 * i] = Math.round(255 * (open.values[i] as number));
    texels[2 * i + 1] = Math.round(127.5 * (1 + ridge));
  }
  return { width, height, texels };
}

// From -1 (a deep hollow) to 1 (a high ridge), by the elmos above the surroundings: low forms count too.
function ridged(above: number): number {
  return above / (Math.abs(above) + HALF_RIDGE);
}

// The heightmap at the grid's points.
function coarse(map: Heightmap): Grid {
  const width = Math.floor((map.width - 1) / FORM_STEP) + 1;
  const height = Math.floor((map.height - 1) / FORM_STEP) + 1;
  const values = new Float32Array(width * height);
  for (let z = 0; z < height; z++)
    for (let x = 0; x < width; x++)
      values[z * width + x] = map.heights[(z * map.width + x) * FORM_STEP] as number;
  return { width, height, values };
}

// 1 where nothing around stands above a point, less the higher the horizon is around it.
function openness(ground: Grid, step: number): Grid {
  const { width, height } = ground;
  const values = new Float32Array(width * height);
  for (let d = 0; d < DIRECTIONS; d++) {
    const angle = ((d + 0.5) / DIRECTIONS) * 2 * Math.PI;
    const horizon = horizonAlong(ground, step, Math.cos(angle), Math.sin(angle));
    for (let i = 0; i < values.length; i++)
      values[i] = (values[i] as number) + (1 - (horizon[i] as number)) / DIRECTIONS;
  }
  return { width, height, values };
}

// The sine of the horizon's height at every point, looking along (dx, dz).
function horizonAlong({ width, height, values }: Grid, step: number, dx: number, dz: number) {
  const slopes = new Float32Array(width * height); // the steepest so far
  for (const distance of DISTANCES) {
    const [ox, oz] = [Math.round(dx * distance), Math.round(dz * distance)];
    const run = Math.hypot(ox, oz) * step;
    for (let z = Math.max(0, -oz); z < Math.min(height, height - oz); z++)
      for (let x = Math.max(0, -ox); x < Math.min(width, width - ox); x++) {
        const i = z * width + x;
        const rise = (values[i + oz * width + ox] as number) - (values[i] as number);
        if (rise > (slopes[i] as number) * run) slopes[i] = rise / run;
      }
  }
  return slopes.map((slope) => slope / Math.sqrt(1 + slope * slope));
}

// The mean over the square of `by` points around each.
function blurred({ width, height, values }: Grid, by: number): Grid {
  const rows = blurredLines(values, width, height, 1, width, by);
  return { width, height, values: blurredLines(rows, height, width, width, 1, by) };
}

function blurredLines(
  from: Float32Array,
  count: number,
  lines: number,
  stride: number,
  lineStride: number,
  by: number,
): Float32Array {
  const to = new Float32Array(from.length);
  for (let line = 0; line < lines; line++) {
    const at = (i: number) => line * lineStride + Math.max(0, Math.min(count - 1, i)) * stride;
    let sum = 0;
    for (let i = -by; i <= by; i++) sum += from[at(i)] as number;
    for (let i = 0; i < count; i++) {
      to[at(i)] = sum / (2 * by + 1);
      sum += (from[at(i + by + 1)] as number) - (from[at(i - by)] as number);
    }
  }
  return to;
}
