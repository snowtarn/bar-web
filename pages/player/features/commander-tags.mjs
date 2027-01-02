// The players' names over their commanders in a replay, over their icons too, as BAR's
// gui_com_nametags.lua has them. What is in sight is asked for every picture, also of a game
// that is paused: the viewer may have chosen another team's fog.

import { element } from "../../ui/dom.mjs";
import { legibleColour } from "../cursors/look.mjs";
import { cssColour } from "../ui/colour.mjs";
import { seesUnit } from "../viewer/seen.mjs";
import { thinLabels } from "./label-thinning.mjs";
import { feature } from "./manifest.mjs";
import { offMinimap, writeLabel } from "./metal-spots.mjs";
import { sharedRangeSettings } from "./range-settings.mjs";
import { screenPoint } from "./screen-point.mjs";

const LOOK_FRAMES = 8; // of the game, between two looks for commanders
const SIZE = { far: 12, near: 15 }; // CSS pixels
const NEAR_HEIGHT = 30; // CSS pixels a commander is high from which its name has the near size
const OVER_MODEL = 10; // elmos, clear of its health bar
const OVER_ICON = 12; // CSS pixels
const GAP = 3; // CSS pixels
const STEP = 32; // elmos between two looks at the ground on the way to the eye
const MOST_STEPS = 64;

const isCommander = ({ units, unitDefs }, id) =>
  units.alive(id) && unitDefs[units.def(id)]?.commander === true;

/** Whether unit `id` is a commander that the chosen view sees. */
export const inSight = (viewer, id) => isCommander(viewer, id) && seesUnit(viewer, id);

/** Whose commander unit `id` is: a name and a colour, null for the map's own. */
export function ownerOf({ units, teams }, players, id) {
  const team = teams[units.team(id)];
  if (!team || team.gaia) return null;
  const player = players.find((p) => p.team === team.id && !p.spectator && p.name);
  return {
    name: player?.name || team.name || `Team ${team.id + 1}`,
    colour: legibleColour(cssColour(team.colour)),
  };
}

/** Every commander alive with its owner, by unit. */
export function commanders(viewer, players) {
  const found = new Map();
  for (let i = 0; i < viewer.units.count; i++) {
    const id = viewer.units.id(i);
    const owner = isCommander(viewer, id) ? ownerOf(viewer, players, id) : null;
    if (owner) found.set(id, owner);
  }
  return found;
}

/** Whether the ground hides a point from the camera. */
export function behindHill(viewer, [x, y, z]) {
  const [ex, ey, ez] = viewer.camera.eye;
  const steps = Math.min(MOST_STEPS, Math.ceil(Math.hypot(ex - x, ez - z) / STEP));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (viewer.groundHeight(x + t * (ex - x), z + t * (ez - z)) > y + t * (ey - y)) return true;
  }
  return false;
}

/** Where the name of a commander that stands at `place` goes, and its size; null when out of view. */
export function placeOf(viewer, id, [x, y, z], { width, height }) {
  const top = [x, y + viewer.unitDefs[viewer.units.def(id)].height + OVER_MODEL, z];
  const at = screenPoint(viewer.viewProjection, top, width, height);
  if (!at || behindHill(viewer, top)) return null;
  const foot = screenPoint(viewer.viewProjection, [x, y, z], width, height);
  const near = !foot || foot[1] - at[1] >= NEAR_HEIGHT;
  const size = near ? SIZE.near : SIZE.far;
  const over = near ? 0 : OVER_ICON;
  return { at: [at[0], at[1] - over - size / 2], size };
}

function tagOf({ name, colour }) {
  const label = element("span", { textContent: name, hidden: true });
  label.style.color = colour;
  return { name, colour, label, written: { hidden: true }, size: 0, width: 0 };
}

const sameOwner = (tag, { name, colour }) => tag?.name === name && tag.colour === colour;

// The tags of the commanders `found`: those that stay keep their label.
function updateTags(tags, found, layer) {
  for (const [id, tag] of tags)
    if (!found.has(id) || !sameOwner(tag, found.get(id))) {
      tag.label.remove();
      tags.delete(id);
    }
  for (const [id, owner] of found) {
    if (tags.has(id)) continue;
    tags.set(id, tagOf(owner));
    layer.append(tags.get(id).label);
  }
}

// A label is measured once per size, and after it was first shown.
function fit(tag, size) {
  if (tag.size !== size) {
    tag.label.style.fontSize = `${size}px`;
    tag.size = size;
    tag.width = 0;
  }
  tag.width ||= tag.label.offsetWidth;
}

function boxOf(tag, place, minimap) {
  if (!place) return { at: null };
  fit(tag, place.size);
  return offMinimap(
    { at: place.at, width: tag.width, height: place.size, rank: place.size },
    minimap,
  );
}

function write(tag, { at }, shown) {
  const transform =
    at && `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translate(-50%, -50%)`;
  writeLabel(tag.label, { hidden: !shown, transform }, tag.written);
}

function drawTags(viewer, canvas, tags, now) {
  const { width, height } = canvas.getBoundingClientRect();
  const alpha = viewer.units.alpha(now);
  const point = new Float32Array(7);
  const shown = [...tags].map(([id, tag]) => {
    const seen = inSight(viewer, id);
    if (seen) viewer.units.interpolate(id, alpha, point, 0);
    const place = seen ? placeOf(viewer, id, point, { width, height }) : null;
    return { tag, box: boxOf(tag, place, viewer.minimapPlace) };
  });
  const kept = thinLabels(
    shown.map(({ box }) => box),
    GAP,
  );
  for (const [i, { tag, box }] of shown.entries()) write(tag, box, kept[i]);
}

function create({ viewer, root, canvas }) {
  const settings = sharedRangeSettings();
  const layer = element("div", { id: "commander-tags", hidden: true });
  root.append(layer);
  const tags = new Map();
  let players = [];
  let lookedAt = Number.NEGATIVE_INFINITY;
  let drawnFor = null; // the viewer's picture the names were last placed over
  const look = () => {
    lookedAt = viewer.units.frame;
    players = viewer.players() ?? players;
    updateTags(tags, commanders(viewer, players), layer);
  };
  const draw = (now) => {
    request = requestAnimationFrame(draw);
    const on = settings.isOn("commandernames") && viewer.showUnits;
    if (layer.hidden === on) layer.hidden = !on;
    if (!on) drawnFor = null;
    if (!on || viewer.framesDrawn === drawnFor) return;
    drawnFor = viewer.framesDrawn;
    if (Math.abs(viewer.units.frame - lookedAt) >= LOOK_FRAMES) look();
    drawTags(viewer, canvas, tags, now);
  };
  let request = requestAnimationFrame(draw);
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
