// The scene's numbers the shaders read. Both backends declare each ahead of every
// shader as SCENE_<name> (a WGSL `const`, a GLSL `#define`), so the shader files
// never repeat a value; a shader converts it to the type it needs.
import { GROUND_CELLS } from "../effects/clouds.ts";
import { FOG_TEXELS_PER_CELL } from "../fog/fog-field.ts";
import { RING } from "../overlays/discs.ts";
import { RANGE_RING } from "../overlays/range-rings.ts";
import { EDGE_BAND, EDGE_BEND, EDGE_BRIGHTNESS, EDGE_CELLS } from "../terrain/map-edge.ts";
import { OCEAN_RADIUS, PLANE_FULL, PLANE_NONE } from "../terrain/map-surroundings.ts";
import { TILE_CELLS } from "../terrain/terrain.ts";
import { STREAM_PARTICLES } from "../units/build-streams.ts";
import { ATLAS_CELLS } from "../units/icon-atlas.ts";
import { SKY } from "./palette.ts";

export const SHADER_CONSTANTS: Readonly<Record<string, number>> = {
  ATLAS_CELLS,
  EDGE_BAND,
  EDGE_BEND,
  EDGE_BRIGHTNESS,
  EDGE_CELLS,
  FOG_TEXELS_PER_CELL,
  GROUND_CELLS,
  OCEAN_RADIUS,
  PLANE_FULL,
  PLANE_NONE,
  RANGE_SEGMENTS: RANGE_RING.segments,
  RANGE_LIFT: RANGE_RING.lift,
  RANGE_LIFT_PER_DISTANCE: RANGE_RING.liftPerDistance,
  RING_SEGMENTS: RING.segments,
  RING_INNER: RING.inner,
  RING_LIFT: RING.lift,
  SKY_R: SKY[0],
  SKY_G: SKY[1],
  SKY_B: SKY[2],
  STREAM_PARTICLES,
  TILE_CELLS,
};
