// The render interface's definition: every record of the block, its fields,
// types and sizes, the constants, flags and enumerations they use, and the
// block's dimensions and regions. The single source of the C++ headers, the
// TypeScript offsets and the tables in docs/snapshot.md (interface/src/generate.ts
// writes them).
import type { Definition } from "../schema.ts";
import { blockConstants, dimensions, regions } from "./block.ts";
import { commands } from "./commands.ts";
import { featuresAndGround } from "./features-and-ground.ts";
import { frames } from "./frames.ts";
import { mapAndChannels } from "./map-and-channels.ts";
import { orders } from "./orders.ts";
import { piecesAndShots } from "./pieces-and-shots.ts";
import { sound } from "./sound.ts";
import { teamsAndViews } from "./teams-and-views.ts";
import { terrain } from "./terrain.ts";
import { ui } from "./ui.ts";
import { LAYOUT_VERSION, LIVE_VERSION } from "./version.ts";
import { water } from "./water.ts";

export const definition: Definition = {
  layoutVersion: LAYOUT_VERSION,
  liveVersion: LIVE_VERSION,
  items: [
    ...frames,
    ...mapAndChannels,
    ...piecesAndShots,
    ...featuresAndGround,
    ...teamsAndViews,
    ...sound,
    ...water,
    ...orders,
    ...terrain,
    ...commands,
    ...ui,
    ...blockConstants,
  ],
  dimensions,
  regions,
};
