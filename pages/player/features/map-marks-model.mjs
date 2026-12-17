// Map points on the minimap: a ring in the drawer's colour fading over BAR's point lifetime
// (BAR gui_point_tracker.lua timeToLive). Labels, arrows, sounds and map lines are left out.

import { ShapeKind } from "../../../renderer/ts/scene/dist/index.js";

export const LIFE_FRAMES = 330;
const RADIUS = 220; // elmos

export function aliveMarks(kept, answer, now) {
  const added = Array.isArray(answer?.marks) ? answer.marks : [];
  return [...kept, ...added].filter((mark) => now - mark.frame < LIFE_FRAMES);
}

export function markShape(mark, now) {
  const fade = Math.max(0, 1 - (now - mark.frame) / LIFE_FRAMES);
  return {
    unit: -1,
    kind: ShapeKind.Disc,
    x: mark.x,
    z: mark.z,
    rx: RADIUS,
    rz: RADIUS,
    fill: [...mark.color, 0.35 * fade],
    outline: [...mark.color, 0.2 + 0.8 * fade],
    width: 2,
  };
}
