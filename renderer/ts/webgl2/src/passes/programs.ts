// Every program a frame is drawn with, by name: what each pass says of its own,
// in one list, so that they are all made together (backend/gl-programs.ts)
// before the passes are. The order is that of their first draws (backend/first-draws.ts):
// after the ground what shows where the units are, as a unit far away is neither a box nor a
// model once the icons are loaded, and the ground would show through the minimap.
import type { Made, ProgramSpec } from "../backend/program.ts";
import { BEAM_PROGRAM } from "./beams.ts";
import { CLOUD_PROGRAMS } from "./clouds.ts";
import { CRATER_PROGRAM } from "./craters.ts";
import { DISC_PROGRAMS } from "./discs.ts";
import { FIRE_PROGRAM } from "./fires.ts";
import { FOG_PROGRAM } from "./fog.ts";
import { GROUND_CONTACT_PROGRAM } from "./ground-contacts.ts";
import { GROUND_MATTER_MAP_PROGRAM } from "./ground-matter-map.ts";
import { GROUND_PLATE_PROGRAM } from "./ground-plates.ts";
import { JET_PROGRAM } from "./jets.ts";
import { LIGHT_PROGRAM } from "./light-map.ts";
import { MINIMAP_PROGRAMS } from "./minimap.ts";
import { MODEL_PROGRAMS } from "./models.ts";
import { ORB_PROGRAM } from "./orbs.ts";
import { ORDER_PROGRAM } from "./orders.ts";
import { BAR_PROGRAM, ICON_PROGRAM } from "./overlays.ts";
import { RANGE_RING_PROGRAM } from "./range-rings.ts";
import { SHADOW_RANGE_PROGRAMS } from "./shadow-range.ts";
import { SHAPE_PROGRAMS } from "./shapes.ts";
import { SHARD_PROGRAM } from "./shards.ts";
import { BUILD_PROGRAM, SHOT_PROGRAMS } from "./shots.ts";
import { SNOW_PROGRAM } from "./snow.ts";
import { SPARK_PROGRAM } from "./sparks.ts";
import { TERRAIN_PROGRAMS } from "./terrain.ts";
import { TRACK_PROGRAM } from "./tracks.ts";
import { WATER_EFFECT_PROGRAM } from "./water-effects.ts";
import { WRECK_BEAM_PROGRAM } from "./wreck-beams.ts";
import { WRECK_PLATE_PROGRAM } from "./wreck-plates.ts";

export const PROGRAMS = {
  ...TERRAIN_PROGRAMS,
  groundMatterMap: GROUND_MATTER_MAP_PROGRAM,
  fogFold: FOG_PROGRAM,
  icons: ICON_PROGRAM,
  ...MINIMAP_PROGRAMS,
  ...MODEL_PROGRAMS,
  ...SHAPE_PROGRAMS,
  ...DISC_PROGRAMS,
  ...SHADOW_RANGE_PROGRAMS,
  craters: CRATER_PROGRAM,
  groundPlates: GROUND_PLATE_PROGRAM,
  wreckPlates: WRECK_PLATE_PROGRAM,
  tracks: TRACK_PROGRAM,
  groundContacts: GROUND_CONTACT_PROGRAM,
  jets: JET_PROGRAM,
  orbs: ORB_PROGRAM,
  sparks: SPARK_PROGRAM,
  waterEffects: WATER_EFFECT_PROGRAM,
  snow: SNOW_PROGRAM,
  shards: SHARD_PROGRAM,
  wreckBeams: WRECK_BEAM_PROGRAM,
  ranges: RANGE_RING_PROGRAM,
  ...SHOT_PROGRAMS,
  builds: BUILD_PROGRAM,
  beams: BEAM_PROGRAM,
  lights: LIGHT_PROGRAM,
  ...CLOUD_PROGRAMS,
  fires: FIRE_PROGRAM,
  orders: ORDER_PROGRAM,
  bars: BAR_PROGRAM,
} satisfies Record<string, ProgramSpec>;

export type Programs = Made<typeof PROGRAMS>;
