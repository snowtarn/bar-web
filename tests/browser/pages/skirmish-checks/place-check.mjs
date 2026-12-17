// The skirmish's place check (placecheck=1): the player places the commander as a person does.
// A click inside the player's own box goes through the page's input (the feature host, so the
// start placing feature takes it as it takes a mouse's), the engine must show the start there
// (the mark on the ground), the card's Ready button starts the game, and the commander must
// stand at the spot and still be there ALIVE_FRAMES later. A player the engine does not count
// as theirs never gets the card, or their commander is not theirs and self-destructs.
//   checkPlace({viewer, host, canvas, team}) -> {ok, spot, placedMs, startedMs, commanderAt, problems}
//   spotInBox(box, map) -> [x, z]: a spot inside the box (the map's middle without a box)
//   placeProblems({...}) -> the problems of what was seen

import { insideBox, ownBox } from "../../../../pages/player/features/start-placing-model.mjs";

const WAIT_MS = 60000;
const PLACED = 48; // elmos from the spot clicked that count as the start placed there
const STANDS = 96; // elmos from the spot that count as the commander standing there
const ALIVE_FRAMES = 300; // ten seconds of game time
const VIEW = 1200; // the camera's distance over the spot
const GRID = 8; // the spots tried across a box whose middle is outside it (a polygon box)
const LEFT_BUTTON = 0;
const READY_BUTTON = ".start-panel button";

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function until(condition, timeoutMs = WAIT_MS) {
  const started = performance.now();
  while (!condition()) {
    if (performance.now() - started > timeoutMs) return null;
    await nextFrame();
  }
  return Math.round(performance.now() - started);
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// A spot inside the box: its middle, else the first of a grid across it that is inside.
export function spotInBox(box, map) {
  if (!box) return [map.width / 2, map.height / 2];
  const at = (fx, fz) => [
    box.xmin + fx * (box.xmax - box.xmin),
    box.zmin + fz * (box.zmax - box.zmin),
  ];
  const middle = at(0.5, 0.5);
  if (insideBox(box, ...middle)) return middle;
  for (let i = 1; i < GRID; i++)
    for (let j = 1; j < GRID; j++) {
      const spot = at(i / GRID, j / GRID);
      if (insideBox(box, ...spot)) return spot;
    }
  return middle;
}

// The problems of a place check: `placing` (the card came), `start` ([x, z] the engine shows),
// `started` (the game ran), `commander` ([x, z] at the start), `alive` (it was there later).
export function placeProblems({ spot, placing, start, started, commander, alive }) {
  if (!placing) return ["the player never got to place a start"];
  if (!start) return ["the click placed no start"];
  if (distance(start, spot) > PLACED)
    return [`the start is at ${start.map(Math.round)}, not at the spot clicked`];
  if (!started) return ["the game did not start after Ready"];
  if (!commander) return ["the player has no commander"];
  if (distance(commander, spot) > STANDS)
    return [`the commander stands at ${commander.map(Math.round)}, not at the start`];
  return alive ? [] : [`the commander is gone ${ALIVE_FRAMES} frames into the game`];
}

const ownUnit = (viewer, team) => viewer.units.ids().find((id) => viewer.units.team(id) === team);
const groundOf = (position) => (position ? [position[0], position[2]] : null);

// Clicks the ground at `spot` through the page's input, with the camera over it.
async function clickAt(viewer, host, canvas, [x, z]) {
  viewer.focus(x, viewer.groundHeight(x, z), z, VIEW);
  await nextFrame();
  await nextFrame();
  const s = viewer.screenPoint(x, viewer.groundHeight(x, z), z);
  const r = canvas.getBoundingClientRect();
  const e = {
    button: LEFT_BUTTON,
    pointerType: "mouse",
    pointerId: 1,
    clientX: r.left + s.x / viewer.pixelRatio,
    clientY: r.top + s.y / viewer.pixelRatio,
  };
  host.pointerDown(e);
  host.pointerUp(e);
}

// Places the start at a spot in the player's box, readies, and follows the commander.
export async function checkPlace({ viewer, host, canvas, team }) {
  const boxes = () => host.part("start-boxes")?.report();
  const placing = () => host.part("start-placing")?.report();
  const choosing = (await until(() => placing()?.phase === "choosing")) !== null;
  const spot = spotInBox(choosing ? ownBox(boxes()) : null, viewer.mapSize());
  const seen = {
    spot,
    placing: choosing,
    start: null,
    started: false,
    commander: null,
    alive: false,
  };
  let placedMs = null;
  let startedMs = null;
  if (choosing) {
    await clickAt(viewer, host, canvas, spot);
    placedMs = await until(() => placing()?.start);
    seen.start = placing()?.start ? [placing().start.x, placing().start.z] : null;
  }
  if (seen.start) {
    document.querySelector(READY_BUTTON)?.click();
    startedMs = await until(() => viewer.units.frame > 0 && ownUnit(viewer, team) !== undefined);
    seen.started = startedMs !== null;
  }
  if (seen.started) {
    const id = ownUnit(viewer, team);
    seen.commander = groundOf(viewer.units.position(id));
    const later = viewer.units.frame + ALIVE_FRAMES;
    await until(() => viewer.units.frame >= later, WAIT_MS);
    seen.alive = viewer.units.ids().includes(id);
  }
  const problems = placeProblems(seen);
  return {
    ok: problems.length === 0,
    spot: spot.map(Math.round),
    placedMs,
    startedMs,
    commanderAt: seen.commander?.map(Math.round) ?? null,
    problems,
  };
}
