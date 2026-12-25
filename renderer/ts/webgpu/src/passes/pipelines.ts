// Every pipeline a frame is drawn with, by name: what each pass says of its own.
// The first ones are all made together (backend/device-pipelines.ts) before the
// passes are, so what the first picture does not need is among the later ones,
// which are made when they are wanted (backend/later-pipelines.ts).
import type { LaterPipelines } from "../backend/later-pipelines.ts";
import type { RenderTarget } from "../backend/render-target.ts";
import { BEAM_PIPELINE } from "./beams.ts";
import { BUILD_PIPELINE } from "./build.ts";
import { CLOUD_PIPELINES } from "./clouds.ts";
import { CRATER_PIPELINE } from "./craters.ts";
import { EDGE_PIPELINE } from "./edge.ts";
import { FIRE_PIPELINE } from "./fires.ts";
import { FRAME_PIPELINES, WHOLE_TERRAIN_PIPELINE } from "./frame-passes.ts";
import { GROUND_CONTACT_PIPELINE } from "./ground-contacts.ts";
import { GROUND_MATTER_MAP_PIPELINE } from "./ground-matter-map.ts";
import { GROUND_PLATE_PIPELINE } from "./ground-plates.ts";
import { ICON_PIPELINE } from "./icons.ts";
import { JET_PIPELINE } from "./jets.ts";
import { LIGHT_PIPELINE } from "./light-map.ts";
import { MINIMAP_PIPELINES } from "./minimap.ts";
import { MODEL_PIPELINES, WHOLE_MODEL_PIPELINES } from "./models.ts";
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

export const FIRST_PIPELINES = {
  ...FRAME_PIPELINES,
  ...MINIMAP_PIPELINES,
  edge: EDGE_PIPELINE,
  sky: SKY_PIPELINE,
  wreckPlates: WRECK_PLATE_PIPELINE,
  selection: SELECTION_PIPELINE,
  icons: ICON_PIPELINE,
} satisfies Record<string, PipelineSpec>;

export type FirstPipelines = Record<keyof typeof FIRST_PIPELINES, GPURenderPipeline>;

/** By what wants them. Each set is made in this order. */
export const LATER_PIPELINES = {
  /**
   * Wanted always, before any other set (backend/device-pipelines.ts). A still picture of a battle
   * looks whole without shots, glows and smoke. The others here have nothing to draw in a first
   * picture: craters and ground plates wait for their atlases and shadow shapes for the models,
   * and orders and ranges come with the page's interface, which is there after it.
   */
  effects: {
    ...SHOT_PIPELINES,
    ...CLOUD_PIPELINES,
    craters: CRATER_PIPELINE,
    groundPlates: GROUND_PLATE_PIPELINE,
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
  },
  /** Wanted with the models, which a page loads after its first picture. */
  models: MODEL_PIPELINES,
  /** Wanted with the models at a quality that draws whole models apart. */
  wholeModels: WHOLE_MODEL_PIPELINES,
  /** Wanted by a quality with looks (scene's quality.ts Quality.look). */
  looks: {
    ...SHADOW_RANGE_PIPELINES,
    groundMatterMap: GROUND_MATTER_MAP_PIPELINE,
    groundContacts: GROUND_CONTACT_PIPELINE,
    tracks: TRACK_PIPELINE,
    wholeTerrain: WHOLE_TERRAIN_PIPELINE,
  },
} satisfies Record<string, Record<string, PipelineSpec>>;

type Later = typeof LATER_PIPELINES;
export type LaterSet = keyof Later;
export type LaterName = { [Set in LaterSet]: keyof Later[Set] }[LaterSet];

/** null: not made yet; the pass that draws with it is left out. */
export type LaterMade = Record<LaterName, GPURenderPipeline | null>;

/** The pipelines, the first ones made, and the target they draw into. */
export interface Pipelines {
  target: RenderTarget;
  render: FirstPipelines;
  fogFold: GPUComputePipeline;
  later: LaterPipelines;
}
