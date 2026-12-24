// Every pipeline a frame is drawn with, by name: what each pass says of its own,
// in one list, so that they are all made together (backend/device-pipelines.ts)
// before the passes are.
import type { RenderTarget } from "../backend/render-target.ts";
import { BEAM_PIPELINE } from "./beams.ts";
import { BUILD_PIPELINE } from "./build.ts";
import { CLOUD_PIPELINES } from "./clouds.ts";
import { CRATER_PIPELINE } from "./craters.ts";
import { EDGE_PIPELINE } from "./edge.ts";
import { FIRE_PIPELINE } from "./fires.ts";
import { FRAME_PIPELINES } from "./frame-passes.ts";
import { GROUND_CONTACT_PIPELINE } from "./ground-contacts.ts";
import { GROUND_MATTER_MAP_PIPELINE } from "./ground-matter-map.ts";
import { GROUND_PLATE_PIPELINE } from "./ground-plates.ts";
import { ICON_PIPELINE } from "./icons.ts";
import { JET_PIPELINE } from "./jets.ts";
import { LIGHT_PIPELINE } from "./light-map.ts";
import { MINIMAP_PIPELINES } from "./minimap.ts";
import { MODEL_PIPELINES } from "./models.ts";
import { ORB_PIPELINE } from "./orbs.ts";
import { ORDER_PIPELINE } from "./orders.ts";
import type { PipelineSpec } from "./pipeline.ts";
import { RANGE_RING_PIPELINE } from "./range-rings.ts";
import { SELECTION_PIPELINE } from "./selection.ts";
import { SHADOW_RANGE_PIPELINES } from "./shadow-range.ts";
import { SHADOW_SHAPE_PIPELINE } from "./shadow-shapes.ts";
import { SHARD_PIPELINE } from "./shards.ts";
import { SHOT_PIPELINES } from "./shots.ts";
import { SKY_PIPELINE } from "./sky.ts";
import { SNOW_PIPELINE } from "./snow.ts";
import { SPARK_PIPELINE } from "./sparks.ts";
import { TRACK_PIPELINE } from "./tracks.ts";
import { WATER_EFFECT_PIPELINE } from "./water-effects.ts";
import { WRECK_BEAM_PIPELINE } from "./wreck-beams.ts";
import { WRECK_PLATE_PIPELINE } from "./wreck-plates.ts";

export const RENDER_PIPELINES = {
  ...FRAME_PIPELINES,
  ...MODEL_PIPELINES,
  ...SHOT_PIPELINES,
  ...CLOUD_PIPELINES,
  ...MINIMAP_PIPELINES,
  ...SHADOW_RANGE_PIPELINES,
  edge: EDGE_PIPELINE,
  sky: SKY_PIPELINE,
  craters: CRATER_PIPELINE,
  groundPlates: GROUND_PLATE_PIPELINE,
  groundMatterMap: GROUND_MATTER_MAP_PIPELINE,
  groundContacts: GROUND_CONTACT_PIPELINE,
  tracks: TRACK_PIPELINE,
  wreckPlates: WRECK_PLATE_PIPELINE,
  selection: SELECTION_PIPELINE,
  ranges: RANGE_RING_PIPELINE,
  shadowShapes: SHADOW_SHAPE_PIPELINE,
  jets: JET_PIPELINE,
  orbs: ORB_PIPELINE,
  sparks: SPARK_PIPELINE,
  waterEffects: WATER_EFFECT_PIPELINE,
  snow: SNOW_PIPELINE,
  shards: SHARD_PIPELINE,
  wreckBeams: WRECK_BEAM_PIPELINE,
  beams: BEAM_PIPELINE,
  lights: LIGHT_PIPELINE,
  fires: FIRE_PIPELINE,
  builds: BUILD_PIPELINE,
  orders: ORDER_PIPELINE,
  icons: ICON_PIPELINE,
} satisfies Record<string, PipelineSpec>;

export type RenderPipelines = Record<keyof typeof RENDER_PIPELINES, GPURenderPipeline>;

/** The pipelines, made, and the target they draw into. */
export interface Pipelines {
  target: RenderTarget;
  render: RenderPipelines;
  fogFold: GPUComputePipeline;
}
