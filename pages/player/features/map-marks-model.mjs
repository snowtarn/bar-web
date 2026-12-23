// What players draw on the map: points with labels, and lines. They stay until erased, or as long
// as BAR's widget leaves them (map_auto_mapmark_eraser.lua eraseTime). A point is also a ring on
// the minimap, fading over its lifetime there (gui_point_tracker.lua timeToLive).

import { ShapeKind } from "../../../renderer/ts/scene/dist/index.js";

export const DRAWN_FRAMES = 60 * 30;
export const RING_FRAMES = 330;
const RADIUS = 220; // elmos
const ERASE_RADIUS = 100; // elmos (InMapDrawModel.cpp EraseNear)

// A spectator's marks are of no ally team. Players erase only players' marks, spectators theirs.
const bySpectator = (mark) => mark.allyTeam === undefined;

const erases = (eraser, mark) =>
  bySpectator(eraser) === bySpectator(mark) &&
  Math.hypot(mark.x - eraser.x, mark.z - eraser.z) < ERASE_RADIUS;

const withNext = (marks, next) =>
  next.type === "erase" ? marks.filter((mark) => !erases(next, mark)) : [...marks, next];

export function aliveMarks(kept, answer, now) {
  const added = Array.isArray(answer?.marks) ? answer.marks : [];
  return added.reduce(withNext, kept).filter((mark) => now - mark.frame < DRAWN_FRAMES);
}

// Those `allyTeam`'s players see: their own side's. -1, the full view, has every one.
export const seenMarks = (marks, allyTeam) =>
  allyTeam < 0 ? marks : marks.filter((mark) => mark.allyTeam === allyTeam);

export const ringedMarks = (marks, now) =>
  marks.filter((mark) => mark.type === "point" && now - mark.frame < RING_FRAMES);

export function markShape(mark, now) {
  const fade = Math.max(0, 1 - (now - mark.frame) / RING_FRAMES);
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
