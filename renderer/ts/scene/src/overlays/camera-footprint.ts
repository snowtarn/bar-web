// What the camera sees of the ground, for the minimap's outline: the
// four corners of the view on the plane y = groundY, as world (x, z), from the
// view-projection matrix (column-major, clip depth 0..1). A corner whose ray
// misses the ground (above the horizon) is taken far along its ray. Writes into
// given arrays, so the draw loop allocates nothing.
import { invert } from "../math/mat4.ts";

const FAR_ALONG = 50; // a ray that misses the ground ends this many near-to-far lengths out
const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1]; // clip x, y of each corner, in order

export class CameraFootprint {
  /** The corners' world x, z: x0 z0 x1 z1 x2 z2 x3 z3 (bottom left, bottom right, top right, top left). */
  readonly corners = new Float32Array(8);
  private readonly inverse = new Float64Array(16);

  /** The corners for `viewProjection` on y = groundY; false (corners kept) if it has no inverse. */
  update(viewProjection: ArrayLike<number>, groundY: number): boolean {
    if (!invert(this.inverse, viewProjection)) return false;
    for (let k = 0; k < 4; k++) this.corner(k, groundY);
    return true;
  }

  private corner(k: number, groundY: number): void {
    const x = CORNERS[2 * k] as number;
    const y = CORNERS[2 * k + 1] as number;
    const m = this.inverse;
    const nw = (m[3] as number) * x + (m[7] as number) * y + (m[15] as number);
    const fw = nw + (m[11] as number);
    const nx = this.unproject(0, x, y, 0, nw);
    const ny = this.unproject(1, x, y, 0, nw);
    const nz = this.unproject(2, x, y, 0, nw);
    const fx = this.unproject(0, x, y, 1, fw);
    const fy = this.unproject(1, x, y, 1, fw);
    const fz = this.unproject(2, x, y, 1, fw);
    const dy = fy - ny;
    let t = Math.abs(dy) > 1e-9 ? (groundY - ny) / dy : Number.POSITIVE_INFINITY;
    if (!(t > 0) || t > FAR_ALONG) t = FAR_ALONG;
    this.corners[2 * k] = nx + (fx - nx) * t;
    this.corners[2 * k + 1] = nz + (fz - nz) * t;
  }

  // Row `row` of the inverse applied to clip (x, y, depth, 1), divided by w.
  private unproject(row: number, x: number, y: number, depth: number, w: number): number {
    const m = this.inverse;
    return (
      ((m[row] as number) * x +
        (m[4 + row] as number) * y +
        (m[8 + row] as number) * depth +
        (m[12 + row] as number)) /
      w
    );
  }
}
