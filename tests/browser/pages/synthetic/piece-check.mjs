// The pixel check that a unit's part moves. With the
// playback paused, the page's engine side publishes two frames that differ only
// in one part of its units (the synthetic tank's turret); a close-up of such a
// unit in class mode must show its other parts (team-coloured by their texture)
// on the same pixels both times (where the turned part covers neither), and the
// turned part on different ones.

import { seconds, until } from "../../../../pages/player/viewer/waits.mjs";
import { maskOverlap } from "../../../../renderer/ts/scene/dist/index.js";
import { askPlayback } from "../viewer/session.mjs";
import { pngDataUrl } from "../viewer/snapshot.mjs";
import { judgePartMoves } from "./judges.mjs";

const HALF = 60; // world units around the unit
const SETTLE_S = 0.3; // after the frame arrived: the pieces' interpolation has ended
const MIN_MASK = 128; // model pixels at least this team-coloured are the fixed parts
const SNAPSHOT_WIDTH = 600;

// The first live unit of definition `def` drawn as its model, or -1.
function unitOf(viewer, def) {
  const { units } = viewer;
  for (let i = 0; i < units.count; i++)
    if (units.def(units.id(i)) === def && viewer.hasModel(def)) return i;
  return -1;
}

// Publishes one frame with the part at `angle` and reads back its close-up.
async function poseAndRead(viewer, publish, angle) {
  const frame = publish(angle);
  await until(() => viewer.units.frame >= frame);
  await seconds(SETTLE_S);
  const classes = await viewer.readCanvas({ classes: true });
  const colour = await viewer.readCanvas();
  return { classes, colour };
}

// publish(angle): the engine side publishes a frame with the part turned to
// `angle` and returns its number. angles: the two to compare.
export async function checkPartMoves(viewer, def, publish, angles) {
  const index = unitOf(viewer, def);
  if (index < 0) return { problems: [`no unit of definition ${def} drawn as its model`] };
  await askPlayback(viewer, { speed: 0, paused: true });
  const [x, y, z] = viewer.units.position(viewer.units.id(index));
  viewer.focus(x, y, z, HALF);
  const a = await poseAndRead(viewer, publish, angles[0]);
  const b = await poseAndRead(viewer, publish, angles[1]);
  await askPlayback(viewer, { speed: 0, paused: false });
  const fixed = maskOverlap(a.classes, b.classes, MIN_MASK, 255, [0, MIN_MASK - 1]);
  const turned = maskOverlap(a.classes, b.classes, 0, MIN_MASK - 1);
  return {
    fixed,
    turned,
    snapshots: {
      partA: await pngDataUrl(a.colour, SNAPSHOT_WIDTH),
      partB: await pngDataUrl(b.colour, SNAPSHOT_WIDTH),
    },
    problems: judgePartMoves(fixed, turned),
  };
}
