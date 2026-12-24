// The frame uniforms as plain data: the floats of webgpu's shaders/include/frame.wgsl `struct Frame`
// (a view-projection matrix, twenty-four vec4s, the shadow map's matrix and two vec4s), packed on the CPU. Every
// backend uploads them as they are (or maps them to its own block); nothing
// here knows a GPU API.

import { DEFAULT_SELECTION_ALPHA } from "../overlays/discs.ts";
import type { ViewCopy } from "../reader/view-copy.ts";
import type { Surroundings } from "../terrain/map-surroundings.ts";
import type { MapTone } from "../terrain/map-tone.ts";
import type { WaterLook } from "../terrain/water-look.ts";
import { effectBits, type Quality } from "../viewer/quality.ts";
import { type Direction, type ShadowView, shadowSun } from "./shadow-view.ts";

/** Floats of the frame uniforms (webgpu's shaders/include/frame.wgsl `struct Frame`). */
export const UNIFORM_FLOATS = 16 + 24 * 4 + 16 + 4 + 4;

// Offsets (in floats) of the uniforms after the view-projection matrix, in the
// order of webgpu's shaders/include/frame.wgsl `struct Frame` (webgpu's shaders/wgsl.test.ts checks they agree).
export const U = {
  sun: 16,
  terrain: 20,
  terrainScale: 24,
  viewport: 28,
  water: 32,
  mode: 36,
  eye: 40,
  modelAmbient: 44,
  modelDiffuse: 48,
  modelSpecular: 52,
  pieces: 56,
  shots: 60,
  view: 64,
  quality: 68,
  haze: 72,
  fog: 76,
  waterAbsorb: 80,
  waterBase: 84,
  waterMin: 88,
  waterSpecular: 92,
  waterFresnel: 96,
  outside: 100,
  ui: 104,
  sky: 108,
  shadow: 112,
  shadowLook: 128,
  lights: 132,
} as const;

export const Mode = { Colour: 0, Classes: 1 } as const;

/** What is beyond the map (map-surroundings.ts), as bits of the frame uniforms' terrain.z. */
export const Outside = { endlessOcean: 1, voidWater: 2 } as const;

// The sun and the models' light: the engine's defaults for a map that sets none
// (CMapInfo::ReadLight), until the map's own arrive.
export interface Lighting {
  sunDirection: readonly number[]; // towards the sun
  modelAmbient: readonly number[];
  modelDiffuse: readonly number[];
  modelSpecular: readonly number[];
  specularExponent: number;
}

export const DEFAULT_LIGHTING: Lighting = {
  sunDirection: [0, 1, 2],
  modelAmbient: [0.4, 0.4, 0.4],
  modelDiffuse: [0.7, 0.7, 0.7],
  modelSpecular: [0.7, 0.7, 0.7],
  specularExponent: 100,
};
/** How much of the sunlight a shadow takes (the engine's default density; the interface has no map's own). */
const SHADOW_DARKNESS = 0.8;
/** How far a surface is moved along its normal before the shadow map is read, in texels. */
const SHADOW_OFFSET = 1.5;
const TERRAIN_AMBIENT = 0.35;
/** The ground's sunlight on a map that sets none (the engine's groundDiffuseColor). */
const GROUND_SUN = [0.5, 0.5, 0.5];

export interface Heightmap {
  heights: Float32Array;
  width: number;
  height: number;
  squareSize: number;
}

export class FrameUniforms {
  readonly data = new Float32Array(UNIFORM_FLOATS);
  /** The direction towards the sun that shadows fall along (shadow-view.ts). */
  shadowSun: Direction = [0, 1, 0];
  private readonly modes: Uint32Array;

  constructor(heightmap: Heightmap) {
    this.modes = new Uint32Array(this.data.buffer, U.mode * 4, 4);
    this.setTerrain(heightmap);
    this.setLighting(DEFAULT_LIGHTING);
    this.setGroundSun(GROUND_SUN);
    this.setMarkers(true);
    this.setBars(1, 1);
    this.setLooks(DEFAULT_SELECTION_ALPHA, 1);
    this.data[U.haze + 3] = 1; // all its light, until the map's tone is known
  }

  /** The view-projection matrix's floats (column-major, clip depth 0..1). */
  get viewProjection(): Float32Array {
    return this.data.subarray(0, 16);
  }

  setTextured(on: boolean): void {
    this.modes[1] = on ? 1 : 0;
  }

  get textured(): boolean {
    return this.modes[1] === 1;
  }

  get markers(): boolean {
    return this.modes[2] === 1;
  }

  setMarkers(on: boolean): void {
    this.modes[2] = on ? 1 : 0;
  }

  /** Mode.Colour, or Mode.Classes: each pixel says what it is (webgpu's shaders/include/frame.wgsl). */
  setMode(mode: number): void {
    this.modes[0] = mode;
  }

  get mode(): number {
    return this.modes[0] as number;
  }

  // How the water looks (water-look.ts); drawn only if the map has water.
  setWater(hasWater: boolean, look: WaterLook): void {
    const u = this.data;
    const s = look.specularFactor;
    const [r, g, b] = look.specularColour;
    u.set([...look.surfaceColour, hasWater ? 1 : 0], U.water);
    u.set([...look.absorb, look.surfaceAlpha], U.waterAbsorb);
    u.set([...look.base, look.ambientFactor], U.waterBase);
    u.set([...look.min, look.specularPower], U.waterMin);
    u.set([r * s, g * s, b * s, look.fresnelMin], U.waterSpecular);
    u.set([look.fresnelMax, look.fresnelPower, 0, 0], U.waterFresnel);
  }

  // What is beyond the map: the bits (Outside) and the water plane colour (with w 1 if the map sets one).
  setSurroundings(s: Surroundings): void {
    const bits =
      (s.endlessOcean ? Outside.endlessOcean : 0) | (s.voidWater ? Outside.voidWater : 0);
    new Uint32Array(this.data.buffer, U.terrain * 4, 4)[2] = bits;
    this.data.set(s.plane ? [...s.plane, 1] : [0, 0, 0, 0], U.outside);
  }

  // The sky and horizon colour the map sets (its fog colour), or null for the default.
  setSky(colour: readonly [number, number, number] | null): void {
    this.data.set(colour ? [...colour, 1] : [0, 0, 0, 0], U.sky);
  }

  /** Whether the map sets a water plane colour (the sky below the horizon has it). */
  get hasPlane(): boolean {
    return this.data[U.outside + 3] === 1;
  }

  /** Whether the ground under water is left out (the engine's SMF_VOID_WATER); a map's, it never changes. */
  get voidWater(): boolean {
    const bits = new Uint32Array(this.data.buffer, U.terrain * 4, 4)[2] as number;
    return (bits & Outside.voidWater) !== 0;
  }

  get hasWater(): boolean {
    return this.data[U.water + 3] === 1;
  }

  // The sun (for terrain and models) and the models' light colours.
  setLighting(light: Lighting): void {
    const u = this.data;
    const [x = 0, y = 1, z = 0] = light.sunDirection;
    const length = Math.hypot(x, y, z) || 1;
    u.set([x / length, y / length, z / length, TERRAIN_AMBIENT], U.sun);
    this.shadowSun = shadowSun(x / length, y / length, z / length);
    u.set([...light.modelAmbient.slice(0, 3), light.specularExponent], U.modelAmbient);
    u.set([...light.modelDiffuse.slice(0, 3), 0], U.modelDiffuse);
    u.set([...light.modelSpecular.slice(0, 3), 0], U.modelSpecular);
  }

  // The strength of the sun's light on the ground (the brightness of its colour), for the scorch marks.
  setGroundSun([r = 0, g = 0, b = 0]: readonly number[]): void {
    this.data[U.terrainScale + 3] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  // The quality settings' shader effects.
  setQuality(quality: Quality): void {
    const words = new Uint32Array(this.data.buffer, U.quality * 4, 4);
    words[0] = effectBits(quality);
    words[1] = quality.look ?? 0;
  }

  // Where the haze starts (distance from the camera), over what
  // distance it reaches its most, and its most (0..1).
  setHaze(start: number, range: number, most: number): void {
    this.data.set([start, 1 / Math.max(range, 1), most], U.haze);
  }

  // How far the pieces are from their previous towards their current pose (0..1).
  setPieceAlpha(alpha: number): void {
    this.data[U.pieces] = alpha;
  }

  /** The map's tone, for the looks being tried out (map-tone.ts). */
  setMapTone({ exposure, lift, middle, contrast }: MapTone): void {
    this.data.set([lift, middle, contrast], U.pieces + 1);
    this.data[U.haze + 3] = exposure;
  }

  // The simulation time drawn (in frames, fractional), for the shots.
  setShotTime(frame: number): void {
    this.data[U.shots] = frame;
  }

  // The simulation time drawn, in frames, for the water's waves (waterFresnel.z).
  setWaterTime(frame: number): void {
    this.data[U.waterFresnel + 2] = frame;
  }

  // Whether the view's grid is drawn, its size and cell size.
  setView(view: ViewCopy): void {
    const u = this.data;
    u[U.view] = view.gridActive ? 1 : 0;
    u[U.view + 1] = view.gridWidth;
    u[U.view + 2] = view.gridHeight;
    u[U.view + 3] = view.gridCellSize;
  }

  // How far the fog is from the grid shown when the newest one came towards it (fog-blend.ts).
  setFogBlend(t: number): void {
    this.data[U.fog] = t;
  }

  // Whether the ground and the minimap are tinted by sight and radar cover (the coverage view).
  setCoverageView(on: boolean): void {
    this.data[U.fog + 1] = on ? 1 : 0;
  }

  // The bars' size: a factor of the whole bar and one of its height alone (1 and 1: as BAR's
  // gui_healthbars_gl4 draws them at its defaults).
  setBars(scale: number, height: number): void {
    this.data[U.ui] = scale;
    this.data[U.ui + 1] = height;
  }

  // How opaque the selection rings are (0..1) and how strongly the fog darkens the ground
  // (1: as drawn at the defaults).
  setLooks(selectionAlpha: number, fogStrength: number): void {
    this.data[U.ui + 2] = selectionAlpha;
    this.data[U.ui + 3] = fogStrength;
  }

  /**
   * The shadow map's matrix, how dark its shadows are, how far a surface is moved out of its
   * own shadow (elmos) and a texel's share of the map's side; null: no shadow map.
   */
  setShadow(view: ShadowView | null, size: number): void {
    const u = this.data;
    u[U.shadowLook] = view ? 1 : 0;
    if (!view) return;
    u.set(view.matrix, U.shadow);
    u[U.shadowLook + 1] = SHADOW_DARKNESS;
    u[U.shadowLook + 2] = view.texel(size) * SHADOW_OFFSET;
    u[U.shadowLook + 3] = 1 / size;
  }

  /** The ground the light map covers (LightView.area); null: nothing is lit. */
  setLights(area: Float32Array | null): void {
    if (area) this.data.set(area, U.lights);
    else this.data.fill(0, U.lights, U.lights + 4);
  }

  // The camera's position, for the models' highlights.
  setEye(eye: Float32Array): void {
    // By element: a view of the three would be allocated each frame.
    for (let k = 0; k < 3; k++) this.data[U.eye + k] = eye[k] as number;
  }

  // Canvas size in pixels, marker size in pixels and the camera's vertical field of view.
  setViewport(width: number, height: number, markerPixels: number, fovY: number): void {
    const u = this.data;
    u[U.viewport] = width;
    u[U.viewport + 1] = height;
    u[U.viewport + 2] = markerPixels;
    u[U.viewport + 3] = height / 2 / Math.tan(fovY / 2);
  }

  // The heightmap's vertices along x and z, its square size and height range.
  private setTerrain(map: Heightmap): void {
    const u = this.data;
    new Uint32Array(u.buffer, U.terrain * 4, 4).set([map.width, map.height, 0, 0]);
    u.set([map.squareSize, minOf(map.heights), maxOf(map.heights), 0], U.terrainScale);
  }
}

// By index: iterating a typed array makes an iterator result per element, over a
// million of them for a large map (about 120 MB of garbage once, at start).
function minOf(values: Float32Array): number {
  let m = Number.POSITIVE_INFINITY;
  for (let i = 0; i < values.length; i++) if ((values[i] as number) < m) m = values[i] as number;
  return m;
}

function maxOf(values: Float32Array): number {
  let m = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < values.length; i++) if ((values[i] as number) > m) m = values[i] as number;
  return m;
}
