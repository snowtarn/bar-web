// The programs' GLSL ES 3.00, from the .vert, .frag and .glsl files in this folder
// (glsl.generated.ts), written by hand from webgpu's WGSL (naga cannot translate
// that WGSL while it reads storage buffers). Each shader starts with its version,
// the scene's constants (SHADER_CONSTANTS) as `#define SCENE_<name>`, then its
// own defines.
import { SHADER_CONSTANTS } from "../../../scene/dist/index.js";
import * as glsl from "./glsl.generated.ts";

/** `#define` lines for the names given (a value after `=`: `PARTICLES=16`). */
function defines(names: readonly string[]): string {
  return names.map((name) => `#define ${name.replace("=", " ")}\n`).join("");
}

/** The scene's constants as `#define SCENE_<name> <value>` lines. */
export const SCENE_DEFINES = defines(
  Object.entries(SHADER_CONSTANTS).map(([name, value]) => `SCENE_${name}=${value}`),
);

/** A shader's source: the version, the scene's constants, the defines `names`, then `source`. */
export function shader(source: string, names: readonly string[] = []): string {
  return `#version 300 es\n${SCENE_DEFINES}${defines(names)}${source}`;
}

/** The uniform block, as webgpu's include/frame.wgsl (glsl.test.ts checks the order). */
export const FRAME_BLOCK = glsl.FRAME_GLSL;

/** Those of include/sunlight.glsl. */
const SUN_SAMPLERS = ["shadowMap", "shadowDepths", "shadowRange"] as const;

export const TERRAIN_VERTEX = shader(glsl.TERRAIN_VERT);
export const TERRAIN_FRAGMENT = shader(glsl.TERRAIN_FRAG);
export const TERRAIN_SAMPLERS = [
  "heights",
  "groundNormals",
  "mapTexture",
  "tiles",
  "distribution",
  "splatNormals",
  "blendNormals",
  "specularTex",
  "fogField",
  "waveTexture",
  ...SUN_SAMPLERS,
  "lightMap",
  "groundShade",
  "matterTexture",
  "matterMap",
] as const;
export const GROUND_MATTER_MAP_VERTEX = shader(glsl.GROUND_MATTER_MAP_VERT);
export const GROUND_MATTER_MAP_FRAGMENT = shader(glsl.GROUND_MATTER_MAP_FRAG);
export const WATER_VERTEX = shader(glsl.WATER_VERT);
export const WATER_FRAGMENT = shader(glsl.WATER_FRAG);
export const EDGE_VERTEX = shader(glsl.EDGE_VERT);
export const EDGE_FRAGMENT = shader(glsl.EDGE_FRAG);
export const EDGE_SAMPLERS = ["heights", "mapTexture", "groundNormals"] as const;
export const SKY_VERTEX = shader(glsl.SKY_VERT);
export const SKY_FRAGMENT = shader(glsl.SKY_FRAG);

export const MODEL_SAMPLERS = [
  "palette",
  "teams",
  "tex1",
  "tex2",
  "normalTex",
  ...SUN_SAMPLERS,
  "lightMap",
  "groundShade",
  "groundPicture",
  "noiseVolume",
] as const;

/**
 * What a model program draws: units, features, or ghosts (buildings being placed, translucent);
 * units and features into the shadow map. The whole ones are units without holes that are wholly shown,
 * whose depth is drawn alone too, before the picture.
 */
export type ModelKind =
  | "units"
  | "wholeUnits"
  | "features"
  | "ghosts"
  | "unitShadows"
  | "wholeUnitShadows"
  | "wholeUnitDepths"
  | "featureShadows";

const MODEL_DEFINES: Record<ModelKind, string[]> = {
  units: [],
  wholeUnits: ["WHOLE"],
  features: ["FEATURES"],
  ghosts: ["GHOST"],
  unitShadows: ["SHADOW"],
  wholeUnitShadows: ["SHADOW", "WHOLE"],
  wholeUnitDepths: ["DEPTH", "WHOLE"],
  featureShadows: ["FEATURES", "SHADOW"],
};

/** The model program's sources for a kind. */
export function modelSources(kind: ModelKind): [string, string] {
  const names = MODEL_DEFINES[kind];
  const depthAlone = names.includes("SHADOW") || names.includes("DEPTH");
  const fragment = depthAlone ? glsl.MODEL_SHADOW_FRAG : glsl.MODEL_FRAG;
  return [shader(glsl.MODEL_VERT, names), shader(fragment, names)];
}

export const SHAPE_SAMPLERS = ["defs", "teams"] as const;

/** The box, marker and shape program's sources, for units or (features) features. */
export function shapeSources(features: boolean): [string, string] {
  const names = features ? ["FEATURES"] : [];
  return [shader(glsl.SHAPE_VERT, names), shader(glsl.SHAPE_FRAG, names)];
}

export const GLOW_FRAGMENT = shader(glsl.GLOW_FRAG);
export const PROJECTILE_VERTEX = shader(glsl.PROJECTILE_VERT);
export const EFFECT_VERTEX = shader(glsl.EFFECT_VERT);
export const TRAIL_VERTEX = shader(glsl.TRAIL_VERT);
export const BUILD_VERTEX = shader(glsl.BUILD_VERT);

export const BAR_VERTEX = shader(glsl.HEALTH_BAR_VERT);
export const BAR_FRAGMENT = shader(glsl.HEALTH_BAR_FRAG);

export const ICON_VERTEX = shader(glsl.ICON_VERT);
export const ICON_FRAGMENT = shader(glsl.ICON_FRAG);

export const RING_VERTEX = shader(glsl.SELECTION_VERT);
export const RING_FRAGMENT = shader(glsl.SELECTION_FRAG);
export const RANGE_RING_VERTEX = shader(glsl.RANGE_RING_VERT);
export const RANGE_RING_FRAGMENT = shader(glsl.RANGE_RING_FRAG);
export const SHADOW_SHAPE_VERTEX = shader(glsl.SHADOW_SHAPE_VERT);
export const SHADOW_SHAPE_FRAGMENT = shader(glsl.SHADOW_SHAPE_FRAG);
export const SHADOW_TILE_FRAGMENT = shader(glsl.SHADOW_TILE_FRAG);
export const SHADOW_AROUND_FRAGMENT = shader(glsl.SHADOW_AROUND_FRAG);
export const CRATER_VERTEX = shader(glsl.CRATER_VERT);
export const CRATER_FRAGMENT = shader(glsl.CRATER_FRAG);
export const GROUND_PLATE_VERTEX = shader(glsl.GROUND_PLATE_VERT);
export const GROUND_PLATE_FRAGMENT = shader(glsl.GROUND_PLATE_FRAG);
export const GROUND_BLOB_VERTEX = shader(glsl.GROUND_BLOB_VERT);
export const GROUND_BLOB_FRAGMENT = shader(glsl.GROUND_BLOB_FRAG);
export const GROUND_CONTACT_VERTEX = shader(glsl.GROUND_CONTACT_VERT);
export const GROUND_CONTACT_FRAGMENT = shader(glsl.GROUND_CONTACT_FRAG);
export const GROUND_TRACK_VERTEX = shader(glsl.GROUND_TRACK_VERT);
export const GROUND_TRACK_FRAGMENT = shader(glsl.GROUND_TRACK_FRAG);
export const JET_VERTEX = shader(glsl.JET_VERT);
export const JET_FRAGMENT = shader(glsl.JET_FRAG);
export const ORB_VERTEX = shader(glsl.ORB_VERT);
export const ORB_FRAGMENT = shader(glsl.ORB_FRAG);
export const SPARKS_VERTEX = shader(glsl.SPARKS_VERT);
export const SPARKS_FRAGMENT = shader(glsl.SPARKS_FRAG);
export const SNOW_VERTEX = shader(glsl.SNOW_VERT);
export const SNOW_FRAGMENT = shader(glsl.SNOW_FRAG);
export const WATER_PARTICLE_VERTEX = shader(glsl.WATER_PARTICLE_VERT);
export const WATER_PARTICLE_FRAGMENT = shader(glsl.WATER_PARTICLE_FRAG);
export const SHARDS_VERTEX = shader(glsl.SHARDS_VERT);
export const SHARDS_FRAGMENT = shader(glsl.SHARDS_FRAG);
export const WRECK_BEAM_VERTEX = shader(glsl.WRECK_BEAM_VERT);
export const WRECK_BEAM_FRAGMENT = shader(glsl.WRECK_BEAM_FRAG);

export const ORDER_VERTEX = shader(glsl.ORDER_VERT);
export const ORDER_FRAGMENT = shader(glsl.ORDER_FRAG);

export const BEAM_VERTEX = shader(glsl.BEAM_VERT);
export const BEAM_FRAGMENT = shader(glsl.BEAM_FRAG);
export const LIGHT_VERTEX = shader(glsl.LIGHT_VERT);
export const LIGHT_FRAGMENT = shader(glsl.LIGHT_FRAG);
export const CLOUD_VERTEX = shader(glsl.CLOUD_VERT);
export const CLOUD_GROUND_VERTEX = shader(glsl.CLOUD_GROUND_VERT);
export const CLOUD_FRAGMENT = shader(glsl.CLOUD_FRAG);
export const FIRE_VERTEX = shader(glsl.FIRE_VERT);
export const FIRE_FRAGMENT = shader(glsl.FIRE_FRAG);

export const FULL_SCREEN_VERTEX = shader(glsl.FULL_SCREEN_VERT);
export const FOLD_FRAGMENT = shader(glsl.FOG_FOLD_FRAG);

export const MAP_VERTEX = shader(glsl.MINIMAP_VERT);
export const MAP_FRAGMENT = shader(glsl.MINIMAP_FRAG);
export const DOT_VERTEX = shader(glsl.MINIMAP_DOT_VERT);
export const DOT_FRAGMENT = shader(glsl.MINIMAP_DOT_FRAG);
export const LINE_VERTEX = shader(glsl.MINIMAP_LINE_VERT);
export const LINE_FRAGMENT = shader(glsl.MINIMAP_LINE_FRAG);
export const SHAPE_VERTEX = shader(glsl.MINIMAP_SHAPE_VERT);
export const SHAPE_FRAGMENT = shader(glsl.MINIMAP_SHAPE_FRAG);
export const ORDER_LINE_VERTEX = shader(glsl.MINIMAP_ORDER_LINE_VERT);
export const ORDER_LINE_FRAGMENT = shader(glsl.MINIMAP_ORDER_LINE_FRAG);

/** The members of a GLSL uniform block or a WGSL struct, in order (tests). */
export function blockMembers(source: string, name: string): string[] {
  const body = new RegExp(`(?:uniform|struct) ${name} \\{([^}]*)\\}`).exec(source)?.[1] ?? "";
  return [...body.matchAll(/^\s*(?:\w+ (\w+)(?:\[\d+\])?;|(\w+):)/gm)].map(
    (m) => (m[1] ?? m[2]) as string,
  );
}
