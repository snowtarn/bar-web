// Shadow shapes: the shadow of each unit drawn as its model where no shadow map is
// drawn (quality.ts), as the shadow of its model's box. The box's shadow on the ground
// is its footprint swept along the sunlight, no further than from a box as high as it is wide:
// a turbine or a mast fills little of a higher one, and a field of them would turn black. The
// backends' shaders draw it (shadow-shape.wgsl, shadow-shape.vert and .frag).
import { BOX_FLOATS, type DefShapes, INSTANCE_FLOATS } from "../units/unit-batches.ts";

/**
 * Floats per shadow shape: the box's middle x, its underside's height, its middle z, how
 * high it is; the direction its x axis has on the ground (x, z), its half sizes x and z.
 */
export const SHADOW_SHAPE_FLOATS = 8;

/** A shadow shape is drawn as this many cells a side, which follow the ground. */
export const SHADOW_SHAPE_CELLS = 2;

/** What the shapes are made from: the model instances by definition (UnitBatches). */
export interface ModelInstances {
  readonly models: Float32Array;
  readonly ranges: Uint32Array;
  readonly rangeCount: number;
}

/** Writes the shadow shape of each model instance into `out`; returns how many. */
export function writeShadowShapes(
  batches: ModelInstances,
  shapes: DefShapes,
  out: Float32Array,
): number {
  const room = Math.floor(out.length / SHADOW_SHAPE_FLOATS);
  let n = 0;
  for (let r = 0; r < batches.rangeCount; r++) {
    const def = batches.ranges[r * 3] as number;
    if (shapes.hasBox[def] !== 1) continue;
    const first = batches.ranges[r * 3 + 1] as number;
    const count = batches.ranges[r * 3 + 2] as number;
    for (let k = first; k < first + count && n < room; k++)
      writeShape(
        batches.models,
        k * INSTANCE_FLOATS,
        shapes.box,
        def,
        out,
        n++ * SHADOW_SHAPE_FLOATS,
      );
  }
  return n;
}

// The shape of the instance at `at`: the box of definition `def` turned about the vertical as
// the model is. A tilt is left out: it hardly changes a shadow this simple.
function writeShape(
  models: Float32Array,
  at: number,
  boxes: Float32Array,
  def: number,
  out: Float32Array,
  o: number,
): void {
  const qx = models[at + 4] as number;
  const qy = models[at + 5] as number;
  const qz = models[at + 6] as number;
  const qw = models[at + 7] as number;
  const x = 1 - 2 * (qy * qy + qz * qz);
  const z = 2 * (qx * qz - qw * qy);
  const length = Math.sqrt(x * x + z * z) || 1;
  const ax = x / length;
  const az = z / length;
  const b = def * BOX_FLOATS;
  const middleX = boxes[b] as number;
  const middleZ = boxes[b + 2] as number;
  const halfHeight = boxes[b + 4] as number;
  const halfX = boxes[b + 3] as number;
  const halfZ = boxes[b + 5] as number;
  out[o] = (models[at] as number) + ax * middleX - az * middleZ;
  out[o + 1] = (models[at + 1] as number) + (boxes[b + 1] as number) - halfHeight;
  out[o + 2] = (models[at + 2] as number) + az * middleX + ax * middleZ;
  out[o + 3] = Math.min(halfHeight, halfX, halfZ) * 2;
  out[o + 4] = ax;
  out[o + 5] = az;
  out[o + 6] = halfX;
  out[o + 7] = halfZ;
}
