// The scene's numbers the shaders read. Both backends declare each ahead of every
// shader as SCENE_<name> (a WGSL `const`, a GLSL `#define`), so the shader files
// never repeat a value; a shader converts it to the type it needs.

import { GROUND_CELLS, SMALL_GROUND_CELLS, SMALL_ON_GROUND } from "../effects/clouds.ts";
import { ORB_RINGS, ORB_SIDES } from "../effects/orbs.ts";
import { SNOW_FLAKES } from "../effects/snow.ts";
import { SPARK_PIECES } from "../effects/sparks.ts";
import { FOG_TEXELS_PER_CELL } from "../fog/fog-field.ts";
import { RING } from "../overlays/discs.ts";
import { BUILDING_PLATE_CELLS, PLATE_CELLS } from "../overlays/ground-plates.ts";
import { RANGE_RING } from "../overlays/range-rings.ts";
import { SHADOW_SHAPE_CELLS } from "../overlays/shadow-shapes.ts";
import {
  EDGE_BAND,
  EDGE_BEND,
  EDGE_BRIGHTNESS,
  EDGE_CELLS,
  EDGE_COPIES,
  SEAM_OVERLAP,
} from "../terrain/map-edge.ts";
import { OCEAN_RADIUS, PLANE_FULL, PLANE_NONE } from "../terrain/map-surroundings.ts";
import { TILE_CELLS } from "../terrain/terrain.ts";
import { STREAM_PARTICLES } from "../units/build-streams.ts";
import { ATLAS_CELLS, CELL } from "../units/icon-atlas.ts";
import { NOISE_SIDE } from "../units/noise-volume.ts";
import { SKY } from "./palette.ts";
import { LOWEST_SUN, SHADOW_TILE, SHADOW_TILES_AROUND } from "./shadow-view.ts";

export const SHADER_CONSTANTS: Readonly<Record<string, number>> = {
  ATLAS_CELLS,
  CELL,
  EDGE_BAND,
  EDGE_BEND,
  EDGE_BRIGHTNESS,
  EDGE_CELLS,
  EDGE_COPIES,
  FOG_TEXELS_PER_CELL,
  GROUND_CELLS,
  OCEAN_RADIUS,
  ORB_RINGS,
  ORB_SIDES,
  PLANE_FULL,
  PLANE_NONE,
  RANGE_SEGMENTS: RANGE_RING.segments,
  RANGE_LIFT: RANGE_RING.lift,
  RANGE_LIFT_PER_DISTANCE: RANGE_RING.liftPerDistance,
  RING_SEGMENTS: RING.segments,
  RING_INNER: RING.inner,
  RING_LIFT: RING.lift,
  SEAM_OVERLAP,
  LOWEST_SUN,
  NOISE_SIDE,
  PLATE_CELLS,
  BUILDING_PLATE_CELLS,
  SMALL_GROUND_CELLS,
  SMALL_ON_GROUND,
  SNOW_FLAKES,
  SHADOW_SHAPE_CELLS,
  SHADOW_TILE,
  SHADOW_TILES_AROUND,
  SKY_R: SKY[0],
  SKY_G: SKY[1],
  SKY_B: SKY[2],
  STREAM_PARTICLES,
  TILE_CELLS,
  SPARK_PIECES,
};
