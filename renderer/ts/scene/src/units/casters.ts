// Which units and features beside the picture throw a shadow into it: they are drawn
// too while the shadow map is (shadow-view.ts).
import type { Heightmap } from "../frame/frame-uniforms.ts";
import { heightAt } from "../terrain/heights.ts";

export class Casters {
  private readonly map: Heightmap;
  private slopeX = 0; // how far a shadow falls to the side per elmo of height
  private slopeZ = 0;
  private on = false;

  constructor(map: Heightmap) {
    this.map = map;
  }

  /** Follows the light of `sun` (towards it); null: no shadows are drawn. */
  follow(sun: readonly [number, number, number] | null): void {
    this.on = sun !== null;
    if (!sun) return;
    this.slopeX = sun[0] / sun[1];
    this.slopeZ = sun[2] / sun[1];
  }

  /** How long a shadow on level ground is for a thing's size: at least the size. */
  get stretch(): number {
    return Math.max(1, Math.sqrt(this.slopeX ** 2 + this.slopeZ ** 2));
  }

  /**
   * Whether the shadow of a sphere may be in the frustum `planes`: the sphere swept from
   * where it is to the ground is not wholly behind one plane.
   */
  castsInto(planes: Float32Array, x: number, y: number, z: number, radius: number): boolean {
    if (!this.on) return false;
    const drop = Math.max(y - heightAt(this.map, x, z), 0) + radius;
    const endX = x - this.slopeX * drop;
    const endY = y - drop;
    const endZ = z - this.slopeZ * drop;
    for (let p = 0; p < 6; p++)
      if (behind(planes, p, x, y, z, radius) && behind(planes, p, endX, endY, endZ, radius))
        return false;
    return true;
  }
}

function behind(
  planes: Float32Array,
  p: number,
  x: number,
  y: number,
  z: number,
  radius: number,
): boolean {
  const at = p * 4;
  const distance =
    (planes[at] as number) * x +
    (planes[at + 1] as number) * y +
    (planes[at + 2] as number) * z +
    (planes[at + 3] as number);
  return distance < -radius;
}
