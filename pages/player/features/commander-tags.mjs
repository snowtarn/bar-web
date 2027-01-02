// Replay labels follow the drawn commander, including at icon distance. Check sight on every
// draw, even while paused: the spectator may have switched sides.
import { element } from "../../ui/dom.mjs";
import { cssColour } from "../ui/colour.mjs";
import { seesUnit } from "../viewer/seen.mjs";
import { thinLabels } from "./label-thinning.mjs";
import { feature } from "./manifest.mjs";
import { offMinimap } from "./metal-spots.mjs";
import { sharedRangeSettings } from "./range-settings.mjs";
import { screenPoint } from "./screen-point.mjs";

export function commanders({ units, unitDefs }) {
  const ids = [];
  for (let i = 0; i < units.count; i++) {
    const id = units.id(i);
    if (unitDefs[units.def(id)]?.commander) ids.push(id);
  }
  return ids;
}

export function owner(viewer, players, id) {
  if (!viewer.units.alive(id) || !seesUnit(viewer, id)) return null;
  const team = viewer.teams[viewer.units.team(id)];
  if (!team || team.gaia) return null;
  const player = players.find((p) => p.team === team.id && !p.spectator && p.name);
  return {
    name: player?.name || team.name || `Team ${team.id + 1}`,
    colour: cssColour(team.colour),
  };
}

// Sample the ray towards the eye while it is close to the ground.
export function behindHill(viewer, x, y, z) {
  const [ex, ey, ez] = viewer.camera.eye;
  const steps = Math.min(64, Math.ceil(Math.hypot(ex - x, ez - z) / 32));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (viewer.groundHeight(x + t * (ex - x), z + t * (ez - z)) > y + t * (ey - y)) return true;
  }
  return false;
}

function place(viewer, id, point, width, height) {
  const [x, y, z] = point;
  const top = y + viewer.unitDefs[viewer.units.def(id)].height;
  const at = screenPoint(viewer.viewProjection, [x, top, z], width, height);
  if (!at || behindHill(viewer, x, top, z)) return null;
  const base = screenPoint(viewer.viewProjection, [x, y, z], width, height);
  const size = base ? Math.min(15, 11 + Math.abs(base[1] - at[1]) / 10) : 15;
  at[1] -= size + 8;
  return { at, size };
}

function create({ viewer, root, canvas }) {
  const settings = sharedRangeSettings();
  const layer = element("div", { id: "commander-tags" });
  root.append(layer);
  const labels = [];
  const point = new Float32Array(7);
  let frame;
  let ids = [];
  let players = [];
  let request;
  function draw(now) {
    request = requestAnimationFrame(draw);
    layer.hidden = !settings.isOn("commandernames") || !viewer.showUnits;
    if (layer.hidden) return;
    const { units } = viewer;
    if (frame !== units.frame) {
      frame = units.frame;
      ids = commanders(viewer);
      players = viewer.players() ?? players;
    }
    const { width, height } = canvas.getBoundingClientRect();
    const alpha = units.alpha(now);
    const boxes = [];
    for (const id of ids) {
      const team = owner(viewer, players, id);
      if (!team) continue;
      units.interpolate(id, alpha, point, 0);
      const pos = place(viewer, id, point, width, height);
      if (!pos) continue;
      const i = boxes.length;
      if (!labels[i]) {
        labels[i] = element("span");
        layer.append(labels[i]);
      }
      const label = labels[i];
      if (label.textContent !== team.name) label.textContent = team.name;
      label.style.color = team.colour;
      label.style.fontSize = `${pos.size}px`;
      label.style.transform = `translate(${pos.at[0]}px, ${pos.at[1]}px) translate(-50%, -50%)`;
      boxes.push(
        offMinimap(
          {
            at: pos.at,
            width: Math.min(160, team.name.length * pos.size),
            height: 18,
            rank: pos.size,
          },
          viewer.minimapPlace,
        ),
      );
    }
    const shown = thinLabels(boxes, 3);
    labels.forEach((label, i) => {
      label.hidden = !shown[i];
    });
  }
  request = requestAnimationFrame(draw);
  return {
    stop() {
      cancelAnimationFrame(request);
      layer.remove();
    },
  };
}

export const commanderTags = feature({
  id: "commander-tags",
  modes: ["recorded", "replay"],
  devices: ["desktop", "phone"],
  parts: ["overlay", "settings"],
  create,
});
