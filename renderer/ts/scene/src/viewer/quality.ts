// What the renderer draws beyond the plain picture (the quality ladder):
// each item a switch, measured for its gain against its cost, and three
// presets of them. Items that only change a shader's arithmetic are bits of
// one uniform (Effect); the others change resources (samplers, passes).

import type { BlastStyleName } from "../effects/blast-styles.ts";
import { TERRAIN_CELLS } from "../terrain/terrain-lod.ts";

/** Shader effects, as bits of the frame uniforms' quality.x. */
export const Effect = {
  skyLight: 2, // ambient light from the sky above and the ground below (models; the engine lights the ground with a flat ambient)
  haze: 4, // distant ground, units and features fade towards the haze colour
  waterSky: 8, // water reflects the sky at grazing angles (Fresnel)
  explosionShapes: 16, // explosions as a hot core in a cooler ring, not a flat disc
  groundSpecular: 32, // the sun's highlight on the ground
  normalMaps: 64, // the models' normal maps (loaded when ModelLoader.normals is on)
  groundNormals: 128, // the ground lit by the full heightmap's normals (else its grid's vertex normals)
  waterWaves: 256, // the water's surface rippled by moving waves (the engine's bump-mapped water)
  waterRefraction: 512, // what is under water seen through the waves, displaced (a copy of the picture before the water)
  unitStateNoise: 1024, // the lightning over paralysed units and the lines over cloaked ones (else a plain tint)
  fineFire: 2048, // a flame thrower's fire with fine threads (else its large ones alone)
} as const;

/** The looks (Quality.look) that make units of one type differ: include/unit-variety.wgsl. */
export const VARIETY_LOOKS = 65536 | 131072 | 262144 | 524288;

/** The looks that draw what the ground is made of: include/ground-matter.wgsl. */
export const MATTER_LOOKS = 2097152 | 4194304;

export type EffectName = keyof typeof Effect;

/** The looks being tried out in battles and on the ground under units (Quality.look). */
export const Look = {
  blasts: 4096,
  shots: 8192,
  glow: 16384,
  smoke: 32768,
  dust: 33554432,
  contact: 67108864,
  tracks: 134217728,
} as const;

export interface Quality {
  /** Looks being tried out (ULTRA_LOOKS), as bits the shaders read with look() (none: 0). */
  look?: number;
  /**
   * Units whose models have levels of detail are drawn at the coarsest that is off by at most this
   * many CSS pixels (level-choice.ts; none or 0: as their own model). WebGPU only.
   */
  levelErrorPixels?: number;
  /** With Look.blasts: the style explosions are drawn in (blast-styles.ts; none: "fire"). */
  blasts?: BlastStyleName;
  effects: Record<EffectName, boolean>;
  /** Anisotropic filtering of the ground's textures: tiles, blend normals, splat detail normals (1: off). */
  tileAnisotropy: number;
  /** Of the models' textures. */
  modelAnisotropy: number;
  /** How the sun's shadows are drawn. */
  shadows: ShadowKind;
  /** The shadow map's side in texels (with shadows "map"). */
  shadowMapSize: number;
  /** With shadows "map": hills throw shadows too, on the ground and the models (ground-shade.ts). */
  groundShade: boolean;
  /**
   * The light map's side in texels (0: none): shots, beams and explosions light the ground, units
   * and wrecks around them (lights.ts).
   */
  lightMapSize: number;
  /** Scorch marks where explosions hit the ground (craters.ts), as BAR's decal widget leaves them. */
  craters: boolean;
  /** Missiles' smoke trails and torpedoes' bubbles (smoke-trails.ts): CPU work and a pass. Their wakes are always drawn. */
  smokeTrails: boolean;
  /**
   * The smoke and dust of large explosions and the clouds and puffs of
   * nuclear launches (clouds.ts); off, a blast draws its flashes and fire only.
   */
  smokeClouds: boolean;
  /**
   * A projectile whose weapon names a model is drawn as it from this many
   * pixels across (projectile-models.ts); smaller, its streak alone shows it.
   */
  projectileModelPixels: number;
  /** Samples per pixel (4: multisampled edges); fixed when the viewer is made (ViewerOptions). */
  samples: number;
  /** The terrain's budget of cells drawn, two triangles each (terrain-lod.ts). */
  terrainCells: number;
}

/**
 * none; shapes: each unit's box throws a simple shadow on the ground (shadow-shapes.ts);
 * map: units, buildings, wrecks and trees throw their own, on the ground and each other,
 * through a shadow map (shadow-view.ts).
 */
export type ShadowKind = "none" | "shapes" | "map";

export type PresetName = "low" | "medium" | "high" | "ultra";

/**
 * From how many pixels across a projectile is drawn as its weapon's model:
 * 2 normally; 3 in the low preset, so that zoomed out a
 * phone draws the streaks alone.
 */
export const PROJECTILE_MODEL_PIXELS = { standard: 2, low: 3 } as const;

/** BAR's own is 2,265 at its medium shadow quality on a 1,920 x 1,080 screen. */
const SHADOW_MAP_SIZE = 2048;

/** Texels of some 2 elmos close up and 10 from far; the smallest lights are 26 elmos in radius. */
const LIGHT_MAP_SIZE = 512;

const NO_EFFECTS: Record<EffectName, boolean> = {
  skyLight: false,
  haze: false,
  waterSky: false,
  explosionShapes: false,
  groundSpecular: false,
  normalMaps: false,
  groundNormals: false,
  waterWaves: false,
  waterRefraction: false,
  unitStateNoise: false,
  fineFire: false,
};

// The water's sky term: in every preset (0.01 to 0.04 ms; without it the
// water is near black against BAR's).
const LOW_EFFECTS: Record<EffectName, boolean> = { ...NO_EFFECTS, waterSky: true };

// The cheap effects (each within a few hundredths of a millisecond of GPU time
// at 4,000 units on a Mac; the ground's normals about 0.04 ms and its specular
// texture a sample per ground pixel, which low leaves out).
const MEDIUM_EFFECTS: Record<EffectName, boolean> = {
  ...LOW_EFFECTS,
  skyLight: true,
  explosionShapes: true,
  groundNormals: true,
  groundSpecular: true,
  // the water's waves: four reads of a precomputed normal texture (water-over.wgsl), some 0.2 ms
  // at 2,880 x 1,800 on an M4 Pro (0.85 ms when they were noise in the shader)
  waterWaves: true,
  unitStateNoise: true, // costs only the pixels of units in these states
  fineFire: true, // costs only the pixels of the fire, but those are drawn many times over
};

/** The looks ultra adds to high, as bits of Quality.look; only WebGPU's shaders draw them. */
export const ULTRA_LOOKS = {
  relief: 2, // the ground's own picture read as height
  variety: 4, // larger and softer patches on the ground
  cliffs: 8, // steep ground with its detail seen from the side
  light: 16, // warm sun, cool shade
  tone: 32, // the picture's brightness and colour by the map's own
  units: 64, // units stand out from the ground
  shadows: 128, // finer shadow map, edges softer with distance, shade where things stand
  beyond: 256, // the land beyond the map calm and dim
  water: 1024, // depth colour, foam at the shore, livelier light
  blasts: 4096, // explosions as fire, smoke and sparks
  shots: 8192, // light around shots, larger muzzle flashes
  glow: 16384, // shots and explosions light more around them
  smoke: 32768, // trails and smoke with body, lit by the sun
  wear: 65536, // units of one type differ: dust, soot, worn edges
  paint: 131072, // each unit its own shade of paint
  detail: 262144, // seams and grain close up
  damage: 524288, // burnt patches by the health lost
  matter: 2097152, // the ground as sand, gravel, grass, rock or snow close up, by the map's own picture
  drifts: 4194304, // that ground in patches at normal height
  bounce: 16777216, // units lit by the ground's colour, with its sun, shade and haze
  dust: 33554432, // dust in the map's own colour, low on units
  contact: 67108864, // worn soil at the walls of buildings
  tracks: 134217728, // footprints and track marks behind what moves
} as const;

const ULTRA_BITS = Object.values(ULTRA_LOOKS).reduce((bits, bit) => bits | bit, 0);

/**
 * What each preset turns on. Low is the plain picture: no effects but the
 * water's sky, no shadows;
 * medium adds what costs next to nothing, the water's waves and true shadows; high adds what costs GPU time or
 * memory (multisampling, the normal maps' textures), the haze and the water's
 * refraction.
 */
const LADDER: Record<Exclude<PresetName, "ultra">, Quality> = {
  low: {
    effects: { ...LOW_EFFECTS },
    tileAnisotropy: 1,
    modelAnisotropy: 4,
    shadows: "none", // shapes cost a phone 2 to 7 % of a frame's GPU time
    shadowMapSize: SHADOW_MAP_SIZE,
    groundShade: false,
    lightMapSize: 0,
    craters: true,
    smokeTrails: false,
    smokeClouds: false,
    projectileModelPixels: PROJECTILE_MODEL_PIXELS.low,
    samples: 1,
    terrainCells: TERRAIN_CELLS / 2,
  },
  medium: {
    effects: MEDIUM_EFFECTS,
    tileAnisotropy: 16,
    modelAnisotropy: 4,
    shadows: "map",
    shadowMapSize: SHADOW_MAP_SIZE,
    groundShade: true,
    lightMapSize: LIGHT_MAP_SIZE,
    craters: true,
    smokeTrails: true,
    smokeClouds: true,
    projectileModelPixels: PROJECTILE_MODEL_PIXELS.standard,
    samples: 1,
    terrainCells: TERRAIN_CELLS,
  },
  high: {
    // the water's refraction (some 1.4 ms of GPU time at 2,880 x 1,800 on an M4 Pro:
    // the frame split in two and copied)
    effects: {
      ...MEDIUM_EFFECTS,
      haze: true,
      normalMaps: true,
      waterRefraction: true,
    },
    tileAnisotropy: 16,
    modelAnisotropy: 16,
    shadows: "map",
    shadowMapSize: SHADOW_MAP_SIZE,
    groundShade: true,
    lightMapSize: LIGHT_MAP_SIZE,
    craters: true,
    smokeTrails: true,
    smokeClouds: true,
    projectileModelPixels: PROJECTILE_MODEL_PIXELS.standard,
    samples: 4,
    terrainCells: TERRAIN_CELLS,
  },
};

/** Ultra is high with the looks being tried out and the detailed models; nothing chooses it by itself. */
export const PRESETS: Record<PresetName, Quality> = {
  ...LADDER,
  ultra: { ...LADDER.high, look: ULTRA_BITS, blasts: "together", levelErrorPixels: 1 },
};

export const DEFAULT_PRESET: PresetName = "medium";

/** The effect bits of a quality, for the shaders. */
export function effectBits(quality: Quality): number {
  let bits = 0;
  for (const [name, bit] of Object.entries(Effect))
    if (quality.effects[name as EffectName]) bits |= bit;
  return bits;
}

/** A copy of a preset, so that changing it leaves the preset as it is. */
export function preset(name: PresetName): Quality {
  const p = PRESETS[name];
  return { ...p, effects: { ...p.effects } };
}

/** Whether a name is a preset's. */
export function isPreset(name: string): name is PresetName {
  return Object.hasOwn(PRESETS, name);
}
