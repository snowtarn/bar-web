// An area order drawn by a drag, as the engine's GUI makes one (engine CGuiHandler::GetCommand):
// the centre where the press met the ground, the radius along the ground to the pointer, held to
// the command's maxRadius.

import { CommandId, ShapeKind } from "../../../renderer/ts/scene/dist/index.js";

export function areaParams(from, to, maxRadius = Number.POSITIVE_INFINITY) {
  const radius = Math.min(maxRadius, Math.hypot(to[0] - from[0], to[2] - from[2]));
  return [from[0], from[1], from[2], radius];
}

export function circlePoints([x, z], radius, n = 48) {
  return Array.from({ length: n }, (_, i) => {
    const angle = (2 * Math.PI * i) / n;
    return [x + radius * Math.cos(angle), z + radius * Math.sin(angle)];
  });
}

const CUSTOM_AREA = [0.5, 0.5, 0.5]; // the engine's customArea: grey, for a command with none of its own

// (BAR cmdcolors_icexuick.txt, the cursor set it loads by default)
const COLOURS = {
  [CommandId.AreaAttack]: [1.0, 0.2, 0.2],
  [CommandId.Attack]: [1.0, 0.2, 0.2],
  [CommandId.Reclaim]: [0.5, 1.0, 0.4],
  [CommandId.Repair]: [1.0, 0.9, 0.2],
  [CommandId.Restore]: [0.0, 1.0, 0.0],
  [CommandId.Resurrect]: [0.9, 0.5, 1.0],
  [CommandId.Capture]: [1.0, 1.0, 0.3],
  [CommandId.LoadUnits]: [0.4, 0.9, 0.9],
  [CommandId.UnloadUnits]: [1.0, 0.8, 0.0],
};

const coloursOf = (commandId) => COLOURS[commandId] ?? CUSTOM_AREA;

const MINIMAP_ALPHA = 0.5; // (CGuiHandler::DrawMapStuff on the minimap)
const NO_OUTLINE = { outline: [0, 0, 0, 0], width: 0 };

// The area on the minimap: a flat disc in the command's colour.
export const minimapArea = (commandId, [x, , z, radius]) => ({
  unit: -1,
  kind: ShapeKind.Disc,
  x,
  z,
  rx: radius,
  rz: radius,
  fill: [...coloursOf(commandId), MINIMAP_ALPHA],
  ...NO_OUTLINE,
});

export function areaColour(commandId, alpha = 1) {
  const [r, g, b] = coloursOf(commandId).map((c) => Math.round(c * 255));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
