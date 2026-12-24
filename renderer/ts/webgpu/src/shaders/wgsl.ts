// The passes' WGSL, from the .wgsl files in this folder (wgsl.generated.ts). Each
// shader starts with the scene's constants (SHADER_CONSTANTS) as `const SCENE_<name>`.
import { SHADER_CONSTANTS } from "../../../scene/dist/index.js";
import * as wgsl from "./wgsl.generated.ts";

/** The scene's constants as `const SCENE_<name> = <value>;` lines. */
export const SCENE_CONSTANTS = Object.entries(SHADER_CONSTANTS)
  .map(([name, value]) => `const SCENE_${name} = ${value};\n`)
  .join("");

const shader = (source: string) => `${SCENE_CONSTANTS}${source}`;

/** The per-frame uniforms and the helpers every shader shares (the GLSL frame block's twin). */
export const FRAME_UNIFORMS = wgsl.FRAME_WGSL;

export const TERRAIN_SHADER = shader(wgsl.TERRAIN_WGSL);
export const WATER_SHADER = shader(wgsl.WATER_WGSL);
export const EDGE_SHADER = shader(wgsl.EDGE_WGSL);
export const SKY_SHADER = shader(wgsl.SKY_WGSL);
export const UNIT_SHADER = shader(wgsl.UNIT_WGSL);
export const MODEL_SHADER = shader(wgsl.MODEL_WGSL);
export const BAR_SHADER = shader(wgsl.HEALTH_BAR_WGSL);
export const ICON_SHADER = shader(wgsl.ICON_WGSL);
export const PROJECTILE_SHADER = shader(wgsl.PROJECTILE_WGSL);
export const TRAIL_SHADER = shader(wgsl.TRAIL_WGSL);
export const EFFECT_SHADER = shader(wgsl.EFFECT_WGSL);
export const BUILD_SHADER = shader(wgsl.BUILD_WGSL);
export const SELECTION_SHADER = shader(wgsl.SELECTION_WGSL);
export const RANGE_RING_SHADER = shader(wgsl.RANGE_RING_WGSL);
export const SHADOW_RANGE_SHADER = shader(wgsl.SHADOW_RANGE_WGSL);
export const SHADOW_SHAPE_SHADER = shader(wgsl.SHADOW_SHAPE_WGSL);
export const CRATER_SHADER = shader(wgsl.CRATER_WGSL);
export const GROUND_PLATE_SHADER = shader(wgsl.GROUND_PLATE_WGSL);
export const GROUND_BLOB_SHADER = shader(wgsl.GROUND_BLOB_WGSL);
export const GROUND_CONTACT_SHADER = shader(wgsl.GROUND_CONTACT_WGSL);
export const GROUND_TRACK_SHADER = shader(wgsl.GROUND_TRACK_WGSL);
export const GROUND_MATTER_MAP_SHADER = shader(wgsl.GROUND_MATTER_MAP_WGSL);
export const JET_SHADER = shader(wgsl.JET_WGSL);
export const ORB_SHADER = shader(wgsl.ORB_WGSL);
export const SPARKS_SHADER = shader(wgsl.SPARKS_WGSL);
export const WATER_PARTICLE_SHADER = shader(wgsl.WATER_PARTICLE_WGSL);
export const SNOW_SHADER = shader(wgsl.SNOW_WGSL);
export const SHARDS_SHADER = shader(wgsl.SHARDS_WGSL);
export const WRECK_BEAM_SHADER = shader(wgsl.WRECK_BEAM_WGSL);
export const ORDER_SHADER = shader(wgsl.ORDER_WGSL);
export const BEAM_SHADER = shader(wgsl.BEAM_WGSL);
export const LIGHT_SHADER = shader(wgsl.LIGHT_WGSL);
export const CLOUD_SHADER = shader(wgsl.CLOUD_WGSL);
export const FIRE_SHADER = shader(wgsl.FIRE_WGSL);
export const FOG_FOLD_SHADER = shader(wgsl.FOG_FOLD_WGSL);
export const MINIMAP_SHADER = shader(wgsl.MINIMAP_WGSL);
