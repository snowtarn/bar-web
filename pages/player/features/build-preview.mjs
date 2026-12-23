// Building placement feature: while a building is chosen, the places the engine's GUI would build
// it at are drawn with footprint, facing mark, ghost model and range rings; a click, a Shift drag
// (a line) or a Shift+Ctrl click (a ring around a unit) gives the order. Every place comes from the engine; the page computes none.
// Extractors snap to resource spots (BAR cmd_extractor_snap).

import { optionsOf } from "../../../renderer/ts/scene/dist/index.js";
import { canvasPoint, groundUnder, isClick } from "./ground.mjs";
import { createLatestRequest } from "./latest-request.mjs";
import { feature } from "./manifest.mjs";
import {
  buildable,
  extractorRequest,
  facingMark,
  footprintCorners,
  givenPlaces,
  givesLine,
  placementOf,
  placementRequest,
} from "./placement.mjs";
import { placementRings, pointerPlace } from "./placement-rings.mjs";
import { defRanges } from "./range-model.mjs";
import { createScreenLayer } from "./screen-layer.mjs";

const LEFT_BUTTON = 0;
const STYLES = {
  allowed: { fill: "rgba(90, 230, 90, 0.18)", line: "rgba(120, 245, 120, 0.95)" },
  blocked: { fill: "rgba(240, 70, 60, 0.22)", line: "rgba(255, 95, 85, 0.95)" },
};
const SNAP_LINE = { colour: "rgba(255, 255, 0, 0.45)", width: 2 }; // cmd_extractor_snap's line
const NO_KEYS = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false };

const keysOf = (e) => ({
  shiftKey: e.shiftKey,
  ctrlKey: e.ctrlKey,
  altKey: e.altKey,
  metaKey: e.metaKey,
});

// False when no part is in front of the camera.
function shape(context, toScreen, viewer, points) {
  const screen = toScreen(points.map(([x, z]) => [x, viewer.groundHeight(x, z), z]));
  if (!screen) return false;
  context.beginPath();
  const [[x0, y0], ...rest] = screen;
  context.moveTo(x0, y0);
  for (const [x, y] of rest) context.lineTo(x, y);
  context.closePath();
  return true;
}

function drawBuild(context, toScreen, viewer, build, placement) {
  const style = buildable(build) ? STYLES.allowed : STYLES.blocked;
  const { xsize, zsize } = placement;
  if (!shape(context, toScreen, viewer, footprintCorners(build, xsize, zsize))) return;
  Object.assign(context, { fillStyle: style.fill, strokeStyle: style.line, lineWidth: 2 });
  context.fill();
  context.stroke();
  if (shape(context, toScreen, viewer, facingMark(build, xsize, zsize))) {
    context.fillStyle = style.line;
    context.fill();
  }
}

function drawSnap(context, project, viewer, placement) {
  const [x, , z] = placement.snap;
  const build = placement.builds[0];
  const from = project([x, viewer.groundHeight(x, z), z]);
  const to = project([build.x, viewer.groundHeight(build.x, build.z), build.z]);
  if (!from || !to) return;
  Object.assign(context, { strokeStyle: SNAP_LINE.colour, lineWidth: SNAP_LINE.width });
  context.beginPath();
  context.moveTo(...from);
  context.lineTo(...to);
  context.stroke();
}

function unitRanges(gameData) {
  const known = { units: new Map(), ranges: new Map() };
  gameData?.units
    .then((units) => Object.assign(known, { units, ranges: defRanges(units) }))
    .catch(() => {}); // game-data.mjs has kept and logged why
  return known;
}

function createPlacementRings(rings, gameData) {
  const known = unitRanges(gameData);
  let key = "";
  return (placement, ground) => {
    const place = placement && ground ? pointerPlace(placement.builds, ground) : null;
    const next = place ? `${placement.def} ${place}` : "";
    if (next === key || !rings) return;
    key = next;
    const def = placement?.def;
    const made = place ? placementRings(known.units.get(def), known.ranges.get(def), place) : [];
    rings.set("placement", made);
  };
}

export const ghostsOf = (placement, team) =>
  placement.builds.map((build) => ({
    def: placement.def,
    x: build.x,
    y: build.y,
    z: build.z,
    facing: build.facing,
    blocked: !buildable(build),
    team,
  }));

function create({
  viewer,
  canvas,
  host,
  channel,
  dataSource,
  rings = null,
  ghosts = null,
  gameData = null,
  playerTeam = 0,
}) {
  if (!dataSource) return {};
  const layer = createScreenLayer(viewer, canvas, "build-preview");
  const pointer = { at: null, keys: NO_KEYS };
  const lines = { given: 0, failed: 0 };
  const extractors = { given: 0, missed: 0, failed: 0 };
  const showRings = createPlacementRings(rings, gameData);
  let press = null; // {down (CSS pixels), from (ground)}
  const waiting = []; // a line's orders waiting for room in the command ring: [id, params, options]
  let shown = null; // the latest placement the engine answered
  let ghosted = null;
  const showGhosts = (placement) => {
    if (placement === ghosted) return;
    ghosted = placement;
    ghosts?.[placement ? "set" : "clear"](
      "placement",
      placement && ghostsOf(placement, playerTeam),
    );
  };
  const latest = createLatestRequest({
    request: dataSource.request,
    onAnswer: (text) => (shown = placementOf(text)),
  });
  const orders = () => host.part("orders");
  const chosenDef = () => {
    const chosen = orders()?.chosenCommand?.() ?? null;
    return chosen !== null && chosen < 0 ? -chosen : null;
  };
  const viewport = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
  const groundAt = (at) => groundUnder(viewer, at, viewport());
  const unitAt = (at) => viewer.pick(at[0] * viewer.pixelRatio, at[1] * viewer.pixelRatio);
  const requestFor = (def, from, to, at, keys) =>
    placementRequest(def, from, to, keys.shiftKey && keys.ctrlKey ? unitAt(at) : -1);
  const follow = (e) => {
    pointer.at = canvasPoint(canvas, e);
    pointer.keys = keysOf(e);
  };
  const keys = (e) => (pointer.keys = keysOf(e));
  canvas.addEventListener("pointermove", follow);
  for (const type of ["keydown", "keyup"]) globalThis.addEventListener(type, keys, true);

  const update = (def) => {
    const ground = pointer.at && groundAt(pointer.at);
    if (ground)
      latest.ask(
        requestFor(def, press?.from ?? ground, ground, pointer.at, pointer.keys),
        optionsOf(pointer.keys),
      );
    if (shown?.def !== def) {
      showRings(null, null);
      showGhosts(null);
      return layer.clear();
    }
    showRings(shown, ground);
    showGhosts(shown);
    layer.draw((context, project, toScreen) => {
      for (const build of shown.builds) drawBuild(context, toScreen, viewer, build, shown);
      if (shown.snap) drawSnap(context, project, viewer, shown);
    });
  };
  const pump = () => {
    while (waiting.length > 0 && channel.order(...waiting[0])) waiting.shift();
  };
  let frame = 0;
  const tick = () => {
    pump();
    const def = chosenDef();
    if (def === null) {
      shown = null;
      press = null;
      layer.clear();
      showRings(null, null);
      showGhosts(null);
    } else update(def);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  const giveLine = (def, from, to, at, e) => {
    const options = optionsOf(e);
    dataSource
      .request(requestFor(def, from, to, at, e), options)
      .then((text) => {
        for (const b of givenPlaces(placementOf(text).builds))
          waiting.push([-def, [b.x, b.y, b.z, b.facing], options]);
        pump();
        lines.given++;
      })
      .catch(() => lines.failed++);
    orders()?.issued?.(e.shiftKey);
  };
  // BAR's orders for the spot, or the engine's click where it no longer snaps.
  const giveExtractor = (def, ground, at, e) => {
    const keys = keysOf(e);
    dataSource
      .request(extractorRequest(def, ground), optionsOf(keys))
      .then((text) => {
        const given = JSON.parse(text).given;
        extractors[given ? "given" : "missed"]++;
        if (given) orders()?.issued?.(keys.shiftKey);
        else orders()?.giveAt?.(at, keys);
      })
      .catch(() => extractors.failed++);
  };
  return {
    pointerDown(e) {
      if (e.button !== LEFT_BUTTON || chosenDef() === null) return false;
      const down = canvasPoint(canvas, e);
      const from = groundAt(down);
      if (!from) return false;
      press = { down, from };
      return true;
    },
    pointerUp(e) {
      const taken = press;
      press = null;
      const def = chosenDef();
      if (!taken || def === null) return;
      const at = canvasPoint(canvas, e);
      const to = groundAt(at);
      if (shown?.def === def && shown.snap && to) giveExtractor(def, to, at, e);
      else if (to && givesLine(e, !isClick(taken.down, at))) giveLine(def, taken.from, to, at, e);
      else orders()?.giveAt?.(at, e);
    },
    pointerCancel() {
      press = null;
    },
    report: () => ({
      place: shown?.builds[0] ? [shown.builds[0].x, shown.builds[0].z] : null,
      places: shown?.builds.length ?? 0,
      blocked: shown?.builds.filter((build) => !buildable(build)).length ?? 0,
      requests: latest.stats(),
      lines: { ...lines },
      extractors: { ...extractors },
      snapped: Boolean(shown?.snap),
      draw: layer.cost(),
    }),
    stop() {
      cancelAnimationFrame(frame);
      canvas.removeEventListener("pointermove", follow);
      for (const type of ["keydown", "keyup"]) globalThis.removeEventListener(type, keys, true);
      layer.remove();
      rings?.clear("placement");
      ghosts?.clear("placement");
    },
  };
}

export const buildPreview = feature({
  id: "build-preview",
  modes: ["skirmish"],
  devices: ["desktop"],
  needs: ["orders", "luaData"],
  parts: ["overlay", "input"],
  priority: 25,
  create,
});
