// An orbit camera over the map: it looks at a target on the ground from a
// distance, turned by yaw around the vertical and tilted by pitch above the
// horizon. World units are the engine's (y up). The renderer owns it.
import { clamp } from "../math/clamp.ts";
import { lookAt, type Mat4, mat4, multiply, perspective } from "../math/mat4.ts";

const MIN_PITCH = 0.15;
const MAX_PITCH = 1.5;
export const MIN_DISTANCE = 50;
const MAX_DISTANCE = 40000;
// A fitted rectangle's corners reach this far from the screen's middle (1: its edge).
const FIT_REACH = 0.92;
const FIT_STEPS = 40;

// The height a camera aims at over ground of height `ground`: the
// water's surface where the ground is below it, as the engine's cameras aim
// (CGround::GetHeightAboveWater). Aiming at the sea floor would put units on the water
// off the middle of the picture.
export function aimHeight(ground: number, hasWater: boolean): number {
  return hasWater ? Math.max(ground, 0) : ground;
}

export class OrbitCamera {
  readonly target = new Float32Array(3);
  readonly eye = new Float32Array(3);
  yaw = 0;
  pitch = 1.0;
  distance = 4000;
  /** How close the camera may come to its target (elmos). */
  minDistance = MIN_DISTANCE;
  /** Whether the target is kept on the surface (settle); false: it stays where it is put, as a point in the air. */
  grounded = true;
  fovY = Math.PI / 4;
  private readonly up = Float32Array.of(0, 1, 0);
  private readonly view: Mat4 = mat4();
  private readonly projection: Mat4 = mat4();
  private readonly fitted: Mat4 = mat4();

  // Moves the target along the ground: right and forward as seen on screen.
  pan(right: number, forward: number): void {
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    this.target[0] += -fz * right + fx * forward;
    this.target[2] += fx * right + fz * forward;
  }

  /** Keeps the target over a map `width` by `height` elmos (null: anywhere). */
  keepOver(bounds: { width: number; height: number } | null): void {
    if (!bounds) return;
    this.target[0] = clamp(this.target[0] as number, 0, bounds.width);
    this.target[2] = clamp(this.target[2] as number, 0, bounds.height);
  }

  /** World units per screen pixel at the target, on a view `height` pixels high. */
  perPixel(height: number): number {
    return (2 * this.distance * Math.tan(this.fovY / 2)) / height;
  }

  rotate(yaw: number, pitch: number): void {
    this.yaw += yaw;
    this.pitch = clamp(this.pitch + pitch, MIN_PITCH, MAX_PITCH);
  }

  // factor > 1 moves away, < 1 closer.
  zoom(factor: number): void {
    this.distance = clamp(this.distance * factor, this.minDistance, MAX_DISTANCE);
  }

  // Looks at the middle of the rectangle from as close as keeps all of it on a screen `aspect`
  // wide for its height, as seen at the camera's yaw and pitch.
  fit(minX: number, minZ: number, maxX: number, maxZ: number, groundY: number, aspect = 1): void {
    this.target[0] = (minX + maxX) / 2;
    this.target[1] = groundY;
    this.target[2] = (minZ + maxZ) / 2;
    const corners = [minX, minZ, maxX, minZ, minX, maxZ, maxX, maxZ];
    this.distance = this.closestShowing(corners, groundY, aspect);
  }

  // The least distance (by bisection, the reach shrinking with distance) at which the points
  // (x, z pairs at height y) are all within FIT_REACH of the screen's middle.
  private closestShowing(points: number[], y: number, aspect: number): number {
    let [near, far] = [MIN_DISTANCE, MAX_DISTANCE];
    for (let i = 0; i < FIT_STEPS; i++) {
      this.distance = Math.sqrt(near * far);
      if (this.shows(points, y, aspect)) far = this.distance;
      else near = this.distance;
    }
    return far;
  }

  // Whether every point is in front of the camera and within FIT_REACH of the screen's middle.
  private shows(points: number[], y: number, aspect: number): boolean {
    const m = this.viewProjection(this.fitted, aspect);
    for (let i = 0; i < points.length; i += 2) {
      const [x, z] = [points[i] as number, points[i + 1] as number];
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      const sx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
      const sy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
      if (w <= 0 || Math.abs(sx) > FIT_REACH || Math.abs(sy) > FIT_REACH) return false;
    }
    return true;
  }

  /** Puts the target on the surface under it (`surface`: the height looked at over x, z), so the
   * eye, above the target, stays above the ground it looks at however close it comes. */
  settle(surface: (x: number, z: number) => number): void {
    if (!this.grounded) return;
    this.target[1] = surface(this.target[0] as number, this.target[2] as number);
  }

  updateEye(): Float32Array {
    const horizontal = Math.cos(this.pitch) * this.distance;
    this.eye[0] = this.target[0] + Math.sin(this.yaw) * horizontal;
    this.eye[1] = this.target[1] + Math.sin(this.pitch) * this.distance;
    this.eye[2] = this.target[2] + Math.cos(this.yaw) * horizontal;
    return this.eye;
  }

  viewProjection(out: Mat4, aspect: number): Mat4 {
    this.updateEye();
    lookAt(this.view, this.eye, this.target, this.up);
    perspective(
      this.projection,
      this.fovY,
      aspect,
      this.distance * 0.01,
      this.distance * 4 + 20000,
    );
    return multiply(out, this.projection, this.view);
  }
}
