// Touch control of the orbit camera. The page's gesture recogniser
// reports finger movements in canvas CSS pixels; this moves the camera so that
// the ground under the fingers stays under them (pan, pinch zoom about the
// fingers, optional two-finger rotate), keeps the point looked at on the map,
// and carries a pan on for a moment after the finger lifts (inertia).
// Nothing here listens to events: the page calls it, and calls update(dt) once
// per drawn frame.
import type { OrbitCamera } from "./orbit-camera.ts";

const INERTIA_SECONDS = 0.3; // the speed falls to 1/e in this time
const STOP_SPEED = 20; // pixels per second: slower than this stops
const MAX_FLING_SPEED = 4000; // pixels per second

export interface Viewport {
  width: number; // CSS pixels
  height: number;
}

export interface Pinch {
  from: [number, number]; // the point between the fingers before, pixels
  to: [number, number]; // and after
  scale: number; // the fingers' distance after / before (> 1: spread, zooms in)
  rotation: number; // radians the fingers turned (counter-clockwise on screen)
}

export class CameraTouch {
  private readonly camera: OrbitCamera;
  /** The map's extent in world units (x from 0 to width, z from 0 to height); null: no limit. */
  bounds: { width: number; height: number } | null = null;
  /** Two fingers turning also turn the camera. */
  rotates = false;
  private velocity: [number, number] = [0, 0];
  private flingFrom: [number, number] = [0, 0];
  private flingViewport: Viewport = { width: 1, height: 1 };

  constructor(camera: OrbitCamera) {
    this.camera = camera;
  }

  /** Whether a fling is still moving the camera. */
  get moving(): boolean {
    return this.velocity[0] !== 0 || this.velocity[1] !== 0;
  }

  /** One finger moved from `from` to `to` (pixels): the ground under it follows it. */
  pan(from: [number, number], to: [number, number], viewport: Viewport): void {
    this.stop();
    this.keepUnder(from, to, viewport);
  }

  /** Two fingers moved: zoom about them, follow them, and turn if rotating is on. */
  pinch(p: Pinch, viewport: Viewport): void {
    this.stop();
    const before = groundPoint(this.camera, p.from, viewport);
    this.camera.zoom(1 / Math.max(1e-3, p.scale));
    if (this.rotates) this.camera.rotate(p.rotation, 0);
    const after = groundPoint(this.camera, p.to, viewport);
    if (before && after) this.shift(before[0] - after[0], before[1] - after[1]);
    this.camera.keepOver(this.bounds);
  }

  /** Zooms by `factor` (< 1 closer) keeping the ground at `at` (pixels) where it is. */
  zoomAt(at: [number, number], factor: number, viewport: Viewport): void {
    this.stop();
    const before = groundPoint(this.camera, at, viewport);
    this.camera.zoom(factor);
    const after = groundPoint(this.camera, at, viewport);
    if (before && after) this.shift(before[0] - after[0], before[1] - after[1]);
    this.camera.keepOver(this.bounds);
  }

  /** The finger lifted at `at` moving at `velocity` pixels per second: keep panning, slowing. */
  fling(at: [number, number], velocity: [number, number], viewport: Viewport): void {
    const speed = Math.hypot(velocity[0], velocity[1]);
    const capped = speed > MAX_FLING_SPEED ? MAX_FLING_SPEED / speed : 1;
    this.velocity = speed < STOP_SPEED ? [0, 0] : [velocity[0] * capped, velocity[1] * capped];
    this.flingFrom = at;
    this.flingViewport = viewport;
  }

  stop(): void {
    this.velocity = [0, 0];
  }

  /** Applies the fling for dt seconds; returns whether the camera moved. */
  update(dt: number): boolean {
    if (!this.moving || dt <= 0) return false;
    const [vx, vy] = this.velocity;
    const from = this.flingFrom;
    const to: [number, number] = [from[0] + vx * dt, from[1] + vy * dt];
    this.keepUnder(from, to, this.flingViewport);
    const decay = Math.exp(-dt / INERTIA_SECONDS);
    this.velocity = Math.hypot(vx, vy) * decay < STOP_SPEED ? [0, 0] : [vx * decay, vy * decay];
    return true;
  }

  private keepUnder(from: [number, number], to: [number, number], viewport: Viewport): void {
    const a = groundPoint(this.camera, from, viewport);
    const b = groundPoint(this.camera, to, viewport);
    if (a && b) this.shift(a[0] - b[0], a[1] - b[1]);
    else this.panFlat(to[0] - from[0], to[1] - from[1], viewport);
    this.camera.keepOver(this.bounds);
  }

  // Above the horizon: pan as if the ground were at the point looked at.
  private panFlat(dx: number, dy: number, viewport: Viewport): void {
    const perPixel = this.camera.perPixel(viewport.height);
    this.camera.pan(-dx * perPixel, dy * perPixel);
  }

  private shift(dx: number, dz: number): void {
    this.camera.target[0] += dx;
    this.camera.target[2] += dz;
  }
}

/** A ray from the camera's eye: where it starts and its direction (not of unit length). */
export interface Ray {
  origin: Vec3;
  dir: Vec3;
}

/** The ray from the camera's eye through canvas pixel `at` (CSS pixels of `viewport`). */
export function viewRay(camera: OrbitCamera, at: [number, number], viewport: Viewport): Ray {
  const e = camera.updateEye();
  const t = camera.target;
  const eye: Vec3 = [e[0] as number, e[1] as number, e[2] as number];
  const f = normalise(sub([t[0] as number, t[1] as number, t[2] as number], eye));
  const r = normalise(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const half = Math.tan(camera.fovY / 2);
  const nx = ((2 * at[0]) / viewport.width - 1) * half * (viewport.width / viewport.height);
  const ny = (1 - (2 * at[1]) / viewport.height) * half;
  return { origin: eye, dir: add(f, add(scale(r, nx), scale(u, ny))) };
}

/**
 * The point (x, z) on the horizontal plane through the camera's target seen at
 * canvas pixel `at`, or null where that pixel looks above the horizon.
 */
export function groundPoint(
  camera: OrbitCamera,
  at: [number, number],
  viewport: Viewport,
): [number, number] | null {
  const { origin: eye, dir } = viewRay(camera, at, viewport);
  if (dir[1] >= -1e-6) return null;
  const s = ((camera.target[1] as number) - eye[1]) / dir[1];
  return [eye[0] + s * dir[0], eye[2] + s * dir[2]];
}

export type Vec3 = [number, number, number];

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale(a: Vec3, k: number): Vec3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}

function normalise(v: Vec3): Vec3 {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}
