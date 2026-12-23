// The view from straight above that the light map is drawn and read with (docs/renderer.md, "Lights
// of shots and explosions"): the rectangle of ground on screen, standing still by whole texels as the
// shadow map's (shadow-view.ts), whose view with the sun overhead it is.
import { LightFloat } from "../effects/lights.ts";
import { type Direction, type Eye, ShadowView } from "./shadow-view.ts";

const OVERHEAD: Direction = [0, 1, 0];

export class LightView {
  /** The middle (x, z), and one over half the sides along x and z: the frame uniforms' `lights`. */
  readonly area = new Float32Array(4);
  /** The longer side of a texel, elmos. */
  texel = 1;
  private readonly view = new ShadowView();

  /** Looks at the ground (at height `ground`) that `camera` sees, for a map `size` texels a side. */
  look(viewProjection: Float32Array, camera: Eye, ground: number, size: number): void {
    this.view.look(viewProjection, camera, ground, OVERHEAD, size);
    this.texel = this.view.texel(size);
    // The map's x is the world's, its y the world's -z.
    const { matrix } = this.view;
    const acrossX = matrix[0] as number;
    const acrossZ = -(matrix[9] as number);
    this.area[0] = -(matrix[12] as number) / acrossX;
    this.area[1] = (matrix[13] as number) / acrossZ;
    this.area[2] = acrossX;
    this.area[3] = acrossZ;
  }

  /** Whether `light` (lights.ts LightFloat) may reach the ground in the map. */
  holds(light: Float32Array): boolean {
    return this.overlaps(light, 0, 0) && this.overlaps(light, 2, 1);
  }

  // Along the world's axis `at` (0: x, 2: z), the map's `axis`.
  private overlaps(light: Float32Array, at: number, axis: number): boolean {
    const { area } = this;
    const middle = area[axis] as number;
    const half = 1 / (area[axis + 2] as number) + (light[LightFloat.radius] as number);
    const start = light[LightFloat.start + at] as number;
    const end = light[LightFloat.end + at] as number;
    return Math.min(start, end) < middle + half && Math.max(start, end) > middle - half;
  }
}
