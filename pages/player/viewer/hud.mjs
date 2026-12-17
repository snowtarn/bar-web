// The viewer's own interface, after BAR's: the minimap (minimap-panel.mjs) and selection with an
// info panel, from the renderer (Viewer) and the render interface's data (hud-model.mjs).
//   mountHud(root, viewer, {read, canvas, select, unitView}): read(path) gives a game archive file
//   (unit pictures); select: false leaves selecting to the page (player/features/selection.mjs);
//   unitView: false goes without the info panel (a skirmish has BAR's: player/barui/).

import { cssColour } from "../ui/colour.mjs";
import { allyTeamName } from "../ui/team-name.mjs";
import { Toggle } from "../ui/toggle.mjs";
import { mountUnitView } from "../ui/unit-view.mjs";
import { readGameJson } from "./game-json.mjs";
import { groupPanel, unitPanel, withEnglishNames } from "./hud-model.mjs";
import { mountMinimap } from "./minimap-panel.mjs";

const PANEL_MS = 250; // the minimap is updated every frame instead (minimap-panel.mjs)
const CLICK_PX = 4; // a press moved less than this is a click, not a box

function element(tag, props = {}, children = []) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...children);
  return e;
}

function wireSelection(canvas, viewer, box, onSelect) {
  viewer.leftButtonPans = false;
  let start = null;
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.shiftKey || e.pointerType === "touch") return; // touch: player/ui/touch-camera.mjs
    start = at(e);
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!start) return;
    const [x, y] = at(e);
    Object.assign(box.style, {
      left: `${Math.min(x, start[0])}px`,
      top: `${Math.min(y, start[1])}px`,
      width: `${Math.abs(x - start[0])}px`,
      height: `${Math.abs(y - start[1])}px`,
    });
    box.hidden = Math.hypot(x - start[0], y - start[1]) < CLICK_PX;
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!start) return;
    const [x, y] = at(e);
    const d = viewer.pixelRatio; // canvas pixels per CSS pixel: the render scale
    const ids =
      Math.hypot(x - start[0], y - start[1]) < CLICK_PX
        ? [viewer.pick(x * d, y * d)].filter((id) => id >= 0)
        : viewer.pickBox([start[0] * d, start[1] * d, x * d, y * d]);
    start = null;
    box.hidden = true;
    onSelect(ids, e.ctrlKey || e.metaKey);
  });
}

function unitsOf(viewer, ids) {
  const { units } = viewer;
  return ids.map((id) => ({
    id,
    def: units.def(id),
    team: units.team(id),
    health: units.health(id),
    built: units.flags(id) & 4 ? units.built(id) : 1,
  }));
}

const LANGUAGE_FILE = "language/en/units.json"; // BAR's English unit names

function nextSelection(before, ids) {
  return ids.length === 1 && before.length === 1 && before[0] === ids[0] ? [] : ids;
}

export function mountHud(
  root,
  viewer,
  { read = null, canvas = null, select = true, unitView = true } = {},
) {
  const hooks = { onSelect: null }; // the interface's: told (before, after) of a mouse selection
  const state = { selection: [], language: null, defs: null, players: null };
  readGameJson(read, LANGUAGE_FILE).then((language) => {
    state.language = language;
    state.defs = null;
  });
  // a kind in a group narrows the selection to it; again: the group from before
  const narrowing = new Toggle();
  const onNarrow = (row) => {
    const before = viewer.selection;
    const pick = narrowing.choose(`def:${row.def}`, before);
    const next = pick.undo ? pick.before : row.ids;
    viewer.setSelection(next);
    hooks.onSelect?.(before, next);
    update();
  };
  const showInfo = unitView ? mountUnitView(root, read, { onNarrow }) : null;
  const minimap = mountMinimap(root, viewer, canvas);
  const box = element("div", { id: "selection-box", hidden: true });
  if (canvas && select) root.append(box);
  if (canvas && select)
    wireSelection(canvas, viewer, box, (ids, add) => {
      const before = viewer.selection;
      state.selection = add
        ? [...new Set([...state.selection, ...ids])]
        : nextSelection(before, ids);
      viewer.setSelection(state.selection);
      hooks.onSelect?.(before, state.selection);
    });
  // for update-rates.mjs: the minimap's pictures, and the fog's changes on it and on the ground
  const stats = {
    minimapUpdates: () => viewer.minimapFrames,
    minimapFogUpdates: () => (minimap.visible ? viewer.fogChanges : 0),
    fogChanges: () => viewer.fogChanges,
  };
  const update = () => {
    const players = viewer.players();
    if (players) state.players = players;
    state.selection = viewer.selection;
    if (state.defs?.source !== viewer.unitDefs)
      state.defs = {
        source: viewer.unitDefs,
        named: withEnglishNames(viewer.unitDefs, state.language),
      };
    showInfo?.(infoContent(viewer, state));
  };
  update();
  const timer = setInterval(update, PANEL_MS);
  return {
    stop: () => clearInterval(timer),
    stats,
    minimap,
    update,
    hooks,
    select: (ids) => {
      state.selection = ids;
      viewer.setSelection(ids);
      update();
    },
  };
}

function ownerOf(viewer, players, team) {
  const info = viewer.teams[team];
  if (!info) return null;
  const player = (players ?? []).find((p) => p.team === team && !p.spectator);
  return {
    name: player?.name ?? info.name,
    colour: cssColour(info.colour),
    team: allyTeamName(info.allyTeam),
  };
}

// What the info panel shows (the renderer asks for the selected unit's details itself).
function infoContent(viewer, state) {
  const ids = state.selection;
  if (ids.length === 0) return null;
  const units = unitsOf(viewer, ids);
  if (units.length > 1)
    return { group: groupPanel(units, state.defs.named, (team) => viewer.teams[team]?.allyTeam) };
  return {
    unit: unitPanel(
      units[0],
      state.defs.named,
      viewer.details(),
      ownerOf(viewer, state.players, units[0].team),
    ),
  };
}
