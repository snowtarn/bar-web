// The minimap as frame data, built every frame the page shows it: a
// rectangle of the canvas (placed by the page in CSS pixels), the map's
// picture with the view's fog (the backend's textures), a dot per unit the
// view shows, and the camera's outline on the ground. The backend draws it at
// the end of the frame's pass, inside that rectangle. The dots' array grows
// with the units (growth.ts); nothing else is allocated per frame.

import { type Growable, grown } from "../frame/growth.ts";
import type { DefShapes } from "../units/unit-batches.ts";
import { Seen, type Visibility } from "../units/unit-visibility.ts";
import { CameraFootprint } from "./camera-footprint.ts";

/** Floats per dot: world x, z, the unit's radius (elmos), and its code (team + 256 · kind). */
export const DOT_FLOATS = 4;
export const DotKind = { Unit: 0, Radar: 1, Ghost: 2, Selected: 3 } as const;
/** Floats of the minimap's uniforms (webgpu's shaders/minimap.wgsl `struct Minimap`). */
export const MINIMAP_UNIFORM_FLOATS = 16;
// Offsets of the uniforms: the rectangle in pixels (x, y, width, height from
// the canvas's top left), the map's size in elmos and the pixel ratio, the
// camera's outline (four corners' x, z).
export const M = { rect: 0, map: 4, corners: 8 } as const;

const DEFAULT_RADIUS = 16; // elmos, a unit whose size is not known yet
const STRIDE = 4; // floats per unit in DotSource's positions

/** Where the page shows the minimap: CSS pixels from the canvas's top left. */
export interface MinimapPlace {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The live units (the unit mirror has these): positions by id, 4 floats each (x, y, z, heading). */
export interface DotSource {
  count: number;
  ids: Uint32Array;
  team: Uint8Array;
  def: Uint16Array;
  previous: Float32Array;
  current: Float32Array;
}

/** What the minimap's dots are made from, each frame. */
export interface MinimapUnits {
  mirror: DotSource;
  alpha: number;
  visibility: Visibility;
  shapes: DefShapes;
  /** The unit sizes table (tables.ts: half width, height, half length, 0 per definition). */
  sizes: Float32Array;
  selected: (id: number) => boolean;
}

/** The canvas drawn into: its size in pixels and pixels per CSS pixel. */
export interface MinimapCanvas {
  width: number;
  height: number;
  pixelRatio: number;
}

export class Minimap implements Growable {
  /** Where the page shows it, or null (not drawn). */
  place: MinimapPlace | null = null;
  /** Whether this frame draws it (placed, and on the canvas). */
  visible = false;
  /** The part of the canvas it is drawn in (pixels: x, y, width, height), clipped to the canvas. */
  readonly scissor = new Int32Array(4);
  readonly uniforms = new Float32Array(MINIMAP_UNIFORM_FLOATS);
  /** The dots (DOT_FLOATS each), dots[0 .. count · DOT_FLOATS). */
  dots: Float32Array;
  count = 0;
  /** Goes up each time the dots are written again (a backend uploads them only then). */
  dotsVersion = 0;
  /**
   * The dots are written again at most this often (ms; 0: every frame). On a
   * slow device, rewriting thousands of dots every frame costs main-thread
   * time a small map does not need; the camera's outline still follows every frame.
   */
  dotsInterval = 0;
  /** Frames built with the minimap shown so far. */
  frames = 0;
  private readonly footprint = new CameraFootprint();
  private readonly error = new Float32Array(3);
  private dotsAt = Number.NEGATIVE_INFINITY;

  constructor(slots: number, mapWidth: number, mapHeight: number) {
    this.dots = new Float32Array(slots * DOT_FLOATS);
    this.uniforms[M.map] = mapWidth;
    this.uniforms[M.map + 1] = mapHeight;
  }

  /** Makes room for `slots` dots. */
  reserve(slots: number): void {
    this.dots = grown(this.dots, slots, DOT_FLOATS);
  }

  /** This frame's minimap (at time `now`, ms): placed on `canvas`, its dots if due, and the camera's outline. */
  build(
    canvas: MinimapCanvas,
    units: MinimapUnits,
    viewProjection: ArrayLike<number>,
    groundY: number,
    now = 0,
  ): void {
    this.visible = this.placeOn(canvas);
    if (!this.visible) return;
    this.frames++;
    this.uniforms[M.map + 2] = canvas.pixelRatio;
    if (this.footprint.update(viewProjection, groundY))
      this.uniforms.set(this.footprint.corners, M.corners);
    if (now - this.dotsAt < this.dotsInterval) return;
    this.dotsAt = now;
    this.writeDots(units);
    this.dotsVersion++;
  }

  // The rectangle in pixels and its part on the canvas; false if none of it is.
  private placeOn({ width, height, pixelRatio }: MinimapCanvas): boolean {
    const place = this.place;
    if (!place) return false;
    const u = this.uniforms;
    u[M.rect] = Math.round(place.x * pixelRatio);
    u[M.rect + 1] = Math.round(place.y * pixelRatio);
    u[M.rect + 2] = Math.round(place.width * pixelRatio);
    u[M.rect + 3] = Math.round(place.height * pixelRatio);
    const x0 = Math.max(0, u[M.rect] as number);
    const y0 = Math.max(0, u[M.rect + 1] as number);
    const x1 = Math.min(width, (u[M.rect] as number) + (u[M.rect + 2] as number));
    const y1 = Math.min(height, (u[M.rect + 1] as number) + (u[M.rect + 3] as number));
    this.scissor[0] = x0;
    this.scissor[1] = y0;
    this.scissor[2] = Math.max(0, x1 - x0);
    this.scissor[3] = Math.max(0, y1 - y0);
    return this.scissor[2] > 0 && this.scissor[3] > 0;
  }

  private writeDots({ mirror, alpha, visibility, shapes, sizes, selected }: MinimapUnits): void {
    const { dots, error } = this;
    let n = 0;
    for (let i = 0; i < mirror.count; i++) {
      const id = mirror.ids[i] as number;
      const team = mirror.team[id] as number;
      const seen = visibility.modeOf(id, team);
      if (seen === Seen.Hidden) continue;
      const at = id * STRIDE;
      let x = lerp(mirror.previous[at] as number, mirror.current[at] as number, alpha);
      let z = lerp(mirror.previous[at + 2] as number, mirror.current[at + 2] as number, alpha);
      if (seen === Seen.Radar && visibility.radarError(id, error, 0)) {
        x += error[0] as number;
        z += error[2] as number;
      }
      const def = mirror.def[id] as number;
      const out = n++ * DOT_FLOATS;
      dots[out] = x;
      dots[out + 1] = z;
      dots[out + 2] = radiusOf(def, shapes, sizes);
      dots[out + 3] = team + 256 * kindOf(seen, selected(id));
    }
    this.count = n;
  }
}

/** The dots' interval (ms) for writing them `perSecond` times a second; 0 (every frame) for 0, a negative or no rate. */
export function dotsInterval(perSecond: number): number {
  return perSecond > 0 && Number.isFinite(perSecond) ? 1000 / perSecond : 0;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function kindOf(seen: number, selected: boolean): number {
  if (seen === Seen.Radar) return DotKind.Radar;
  if (seen === Seen.Ghost) return DotKind.Ghost;
  return selected ? DotKind.Selected : DotKind.Unit;
}

// The unit's size: its model's bounding radius, else the larger half side of its box.
function radiusOf(def: number, shapes: DefShapes, sizes: Float32Array): number {
  if (shapes.hasModel[def] === 1) return shapes.radius[def] as number;
  const box = Math.max(sizes[def * 4] ?? 0, sizes[def * 4 + 2] ?? 0);
  return box > 0 ? box : DEFAULT_RADIUS;
}
