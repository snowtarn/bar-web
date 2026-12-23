// Start boxes and start positions on the minimap, as BAR shows them before the game starts
// (BAR map_startbox.lua). A polygon box is dotted along its outline: the minimap draws only
// boxes and discs.

import { ShapeKind } from "../../../renderer/ts/scene/dist/index.js";
import { boxRing } from "./start-placing-model.mjs";

const BOX_FILL_ALPHA = 0.18;
const BOX_OUTLINE_ALPHA = 0.85;
const OWN_FILL_ALPHA = 0.32;
const OTHER_FILL_ALPHA = 0.1;
const OTHER_OUTLINE_ALPHA = 0.5;
const START_RADIUS = 110; // elmos
const WHITE = [1, 1, 1];

const withAlpha = (colour, alpha) => [...colour, alpha];

// The player's own box is stronger while they place their start.
function boxAlphas(box, answer) {
  if (!answer.placing) return [BOX_FILL_ALPHA, BOX_OUTLINE_ALPHA, 2];
  if (box.allyTeam === answer.allyTeam) return [OWN_FILL_ALPHA, 1, 3];
  return [OTHER_FILL_ALPHA, OTHER_OUTLINE_ALPHA, 1.5];
}

function boxShape(box, colour, answer) {
  const [fill, outline, width] = boxAlphas(box, answer);
  return {
    unit: -1,
    kind: ShapeKind.Box,
    x: (box.xmin + box.xmax) / 2,
    z: (box.zmin + box.zmax) / 2,
    rx: (box.xmax - box.xmin) / 2,
    rz: (box.zmax - box.zmin) / 2,
    fill: withAlpha(colour, fill),
    outline: withAlpha(colour, outline),
    width,
  };
}

const DOT_STEP = 120; // elmos
const DOT_RADIUS = 35;

function outlineDots(box, colour, answer) {
  const [, outline] = boxAlphas(box, answer);
  return boxRing(box, DOT_STEP).map(([x, z]) => ({
    unit: -1,
    kind: ShapeKind.Disc,
    x,
    z,
    rx: DOT_RADIUS,
    rz: DOT_RADIUS,
    fill: withAlpha(colour, outline),
    outline: withAlpha(colour, 0),
    width: 0,
  }));
}

const boxShapes = (box, colour, answer) =>
  box.outline ? outlineDots(box, colour, answer) : [boxShape(box, colour, answer)];

function startShape(start) {
  return {
    unit: -1,
    kind: ShapeKind.Disc,
    x: start.x,
    z: start.z,
    rx: START_RADIUS,
    rz: START_RADIUS,
    fill: withAlpha(start.color, 1),
    outline: withAlpha(WHITE, 1),
    width: 1.5,
  };
}

// `allyTeam`'s players see where their own side starts; -1, the full view, sees every start.
export const seenStarts = (answer, allyTeam) =>
  allyTeam < 0
    ? answer
    : { ...answer, starts: answer.starts.filter((start) => start.allyTeam === allyTeam) };

export function startShapes(answer) {
  const colourOf = (box) =>
    box.color ?? answer.starts.find((s) => s.allyTeam === box.allyTeam)?.color ?? WHITE;
  return [
    ...answer.boxes.flatMap((box) => boxShapes(box, colourOf(box), answer)),
    ...answer.starts.map(startShape),
  ];
}

// An empty list may come as an object.
export function readStartAnswer(answer) {
  const list = (value) => (Array.isArray(value) ? value : []);
  return {
    boxes: list(answer?.boxes),
    starts: list(answer?.starts),
    placing: answer?.placing === true,
    ready: answer?.ready === true,
    team: answer?.team ?? null,
    allyTeam: answer?.allyTeam ?? null,
    draft: answer?.draft ?? null,
  };
}
