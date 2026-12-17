// The skirmish's order check (ordercheck=1): selects the player's commander as the HUD does,
// right-clicks the ground towards the map's middle through the page's own handler (a dispatched
// pointer event would meet the camera's pointer capture) and times the engine's response.

import { nextFrame } from "./waits.mjs";

const STEP = 400; // elmos towards the map's middle
const MOVED = 32; // elmos that count as having started to move
const ARRIVED = 64; // elmos from the target that count as there
const WAIT_MS = 30000;
const NO_KEYS = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false };

async function until(condition, timeoutMs = WAIT_MS) {
  const started = performance.now();
  while (!condition()) {
    if (performance.now() - started > timeoutMs) return null;
    await nextFrame();
  }
  return performance.now() - started;
}

function ownUnit(viewer, team) {
  return viewer.units.ids().find((id) => viewer.units.team(id) === team) ?? -1;
}

export function towardsMiddle(from, map, step = STEP) {
  const dx = map.width / 2 - from[0];
  const dz = map.height / 2 - from[2];
  const length = Math.hypot(dx, dz) || 1;
  return [from[0] + (step * dx) / length, from[2] + (step * dz) / length];
}

const distance2d = (a, x, z) => Math.hypot(a[0] - x, a[2] - z);

async function aimAt(viewer, point, target) {
  viewer.focus(point[0], point[1], point[2], STEP * 2);
  await nextFrame();
  await nextFrame();
  const s = viewer.screenPoint(target[0], target[1], target[2]);
  return [s.x / viewer.pixelRatio, s.y / viewer.pixelRatio];
}

async function selectInEngine(hud, skirmish, id) {
  hud.select([id]);
  return until(() => skirmish.status().selectedCount === 1);
}

async function moveTo(viewer, skirmish, id, from, target) {
  const at = await aimAt(viewer, from, target);
  const frameAtOrder = viewer.units.frame;
  const before = skirmish.sent.orders;
  skirmish.rightClickAt(at, NO_KEYS);
  const orderSent = skirmish.sent.orders === before + 1;
  const startMs = await until(
    () => distance2d(viewer.units.position(id), from[0], from[2]) > MOVED,
  );
  const framesToStart = viewer.units.frame - frameAtOrder;
  const arriveMs = await until(
    () => distance2d(viewer.units.position(id), target[0], target[2]) < ARRIVED,
  );
  return { clickedAt: at.map(Math.round), orderSent, startMs, framesToStart, arriveMs };
}

// `team`: the player's (0 in a local game; a network game's is the autohost's choice).
export async function checkOrder({ viewer, hud, skirmish, team = 0 }) {
  if ((await until(() => ownUnit(viewer, team) >= 0)) === null)
    return { error: "no unit of the player" };
  const id = ownUnit(viewer, team);
  const from = viewer.units.position(id);
  const [x, z] = towardsMiddle(from, viewer.mapSize());
  const target = [x, viewer.groundHeight(x, z), z];
  const selectMs = await selectInEngine(hud, skirmish, id);
  const move = await moveTo(viewer, skirmish, id, from, target);
  return {
    unit: id,
    from: from.map(Math.round),
    target: target.map(Math.round),
    clickedAt: move.clickedAt,
    ordered: skirmish.sent.last?.ground.map(Math.round) ?? null,
    orderSent: move.orderSent,
    selectMs,
    startMs: move.startMs,
    framesToStart: move.framesToStart,
    arriveMs: move.arriveMs,
    end: viewer.units.position(id).map(Math.round),
    status: skirmish.status(),
    ok: move.orderSent && selectMs !== null && move.startMs !== null && move.arriveMs !== null,
  };
}
