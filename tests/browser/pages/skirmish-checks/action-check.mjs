// The skirmish's action check (actioncheck=1): Grid's keys pressed on the page (dispatched key
// events, through the feature host to the engine's keyboard, where BAR's bindings resolve them)
// and right clicks through the orders feature,
// measured on the engine's side of the command channel:
//   groups      Ctrl+1 puts the commander in group 1, Esc clears the selection, 1 selects it again
//   idle        Ctrl+Tab selects the idle builder (the commander)
//   attack      an enemy unit given next to the commander (the engine's cheat and give actions,
//               for the check only) is right-clicked: the engine's default command is attack
//   reclaim     its wreck is right-clicked: the default command is reclaim; before that, E
//               chooses reclaim in the engine's GUI (the page follows it) and Esc drops it there
// The check ends with cheats off again. At the moments worth a picture it names its stage in
// `globalThis.actionCheckStage` and holds for HOLD_MS, for a script that takes screenshots.

import { sameSelection } from "../../../../pages/player/features/selection.mjs";
import { PLAYER_TEAM } from "../../../../pages/player/skirmish/setup.mjs";
import { towardsMiddle } from "../../../../pages/player/viewer/skirmish-check.mjs";

const ENEMY_TEAM = 1;
const ENEMY_UNIT = "corak"; // Cortex's Grunt
const ENEMY_DISTANCE = 160; // elmos from the commander
const VIEW_HALF = 300; // elmos the camera spans while it aims
const WAIT_MS = 20000;
const FIGHT_MS = 60000;
const CMD_ATTACK = 20;
const CMD_RECLAIM = 90;
const NO_KEYS = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false };
const HOLD_MS = 1500;

const NEAR = 120; // elmos from the give point that count as the given unit
const CHEAT_FRAMES = 10;
const SETTLE_FRAMES = 300; // game frames before the check: the commander's arrival, models loaded // game frames for the server's answer to the cheat action

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function until(condition, timeoutMs = WAIT_MS) {
  const started = performance.now();
  while (!condition()) {
    if (performance.now() - started > timeoutMs) return null;
    await nextFrame();
  }
  return Math.round(performance.now() - started);
}

// Names the check's stage for a screenshot script and holds there a moment.
function stage(name) {
  globalThis.actionCheckStage = name;
  return new Promise((resolve) => setTimeout(resolve, HOLD_MS));
}

const sorted = (ids) => [...ids].sort((a, b) => a - b);
const sameIds = (a, b) => sameSelection(sorted(a), sorted(b));

// A key press as the page hears one (the host listens on the window, in the capture phase).
function press(key, code, mods = {}) {
  const init = { key, code, bubbles: true, cancelable: true, ...mods };
  globalThis.dispatchEvent(new KeyboardEvent("keydown", init));
  globalThis.dispatchEvent(new KeyboardEvent("keyup", init));
}

// Milliseconds until the page and the engine both hold `ids` (null: never).
function selectionHeld(viewer, channel, ids) {
  return until(
    () =>
      channel.settled() &&
      sameIds(viewer.selection, ids) &&
      sameIds(channel.engineSelection() ?? [-1], ids),
  );
}

async function checkGroups(viewer, channel, commander) {
  press("1", "Digit1", { ctrlKey: true });
  const set = await until(() => channel.settled());
  press("Escape", "Escape");
  const cleared = await selectionHeld(viewer, channel, []);
  await nextFrame();
  press("1", "Digit1");
  const recalled = await selectionHeld(viewer, channel, [commander]);
  await stage("group-recalled");
  return {
    setMs: set,
    clearedMs: cleared,
    recalledMs: recalled,
    ok: cleared !== null && recalled !== null,
  };
}

async function checkIdleBuilder(viewer, channel, commander) {
  press("Escape", "Escape");
  await selectionHeld(viewer, channel, []);
  press("Tab", "Tab", { ctrlKey: true });
  const selectedMs = await selectionHeld(viewer, channel, [commander]);
  return { selectedMs, ok: selectedMs !== null };
}

// Waits until `frames` game frames have passed.
function framesPass(viewer, frames) {
  const from = viewer.units.frame;
  return until(() => viewer.units.frame >= from + frames);
}

// Sends engine actions (not a key) and waits until the engine has taken them.
async function engineDoes(channel, lines) {
  channel.action(lines);
  await until(() => channel.settled());
}

// The enemy unit nearest `at` within NEAR elmos, or undefined.
function enemyNear(viewer, at) {
  const distance = (id) => {
    const p = viewer.units.position(id);
    return Math.hypot(p[0] - at[0], p[2] - at[2]);
  };
  return viewer.units
    .ids()
    .filter((id) => viewer.units.team(id) === ENEMY_TEAM && distance(id) < NEAR)
    .sort((a, b) => distance(a) - distance(b))[0];
}

// Gives an enemy unit at `at` (x, y, z); its id once the page has it, or null.
async function giveEnemy(viewer, channel, at) {
  const [x, y, z] = at.map(Math.round);
  await engineDoes(channel, ["cheat 1"]);
  await framesPass(viewer, CHEAT_FRAMES);
  await engineDoes(channel, [`give 1 ${ENEMY_UNIT} ${ENEMY_TEAM} @${x},${y},${z}`]);
  await until(() => enemyNear(viewer, at) !== undefined);
  return enemyNear(viewer, at) ?? null;
}

// Puts the camera over `point`, waits for a frame, and returns where `point` is (CSS pixels).
async function aimAt(viewer, point) {
  viewer.focus(point[0], point[1], point[2], VIEW_HALF);
  await nextFrame();
  await nextFrame();
  const s = viewer.screenPoint(point[0], point[1], point[2]);
  return [s.x / viewer.pixelRatio, s.y / viewer.pixelRatio];
}

// Right-clicks at `point` with the commander selected; the command the engine gave (or -1).
async function rightClickOn(ctx, point) {
  const { viewer, hud, skirmish, channel, commander } = ctx;
  hud.select([commander]);
  await selectionHeld(viewer, channel, [commander]);
  const at = await aimAt(viewer, point);
  skirmish.rightClickAt(at, NO_KEYS);
  await until(() => channel.settled());
  return { at: at.map(Math.round), command: channel.status().clickCommand };
}

// Takes the stage's picture, then waits(); the milliseconds from now to its end (null: never).
async function sinceClick(name, waits) {
  const clicked = performance.now();
  await stage(name);
  return (await waits()) === null ? null : Math.round(performance.now() - clicked);
}

// Milliseconds until unit `id` is gone (null: never); `place` follows it until then.
function untilGone(viewer, id, place) {
  return until(() => {
    if (!viewer.units.ids().includes(id)) return true;
    place.splice(0, 3, ...viewer.units.position(id));
    return false;
  }, FIGHT_MS);
}

async function checkAttack(ctx, enemy) {
  const { viewer } = ctx;
  const place = [...viewer.units.position(enemy)];
  const click = await rightClickOn(ctx, place);
  const killedMs = await sinceClick("attacking", () => untilGone(viewer, enemy, place));
  return {
    enemy,
    ...click,
    killedMs,
    place: place.map(Math.round),
    ok: click.command === CMD_ATTACK && killedMs !== null,
  };
}

// The feature drawn at `place` once there is one (-1: none within the wait), and its pixel.
async function featureAt(viewer, place) {
  const at = await aimAt(viewer, place);
  const d = viewer.pixelRatio;
  const pick = () => viewer.pickFeature(at[0] * d, at[1] * d);
  await until(() => pick() >= 0);
  return { wreck: pick(), pick };
}

// Reclaim chosen with its key in the engine's GUI becomes the page's chosen command (the hint);
// Esc drops it there and here, and keeps the selection.
async function chooseReclaimAndCancel(ctx) {
  const { viewer, hud, skirmish, channel, commander } = ctx;
  const chosen = () => skirmish.chosenCommand();
  hud.select([commander]);
  await selectionHeld(viewer, channel, [commander]);
  press("e", "KeyE");
  const chosenMs = await until(() => chosen() === CMD_RECLAIM);
  await stage("reclaim-chosen");
  press("Escape", "Escape");
  const droppedMs = await until(() => chosen() === null);
  await nextFrame();
  return { chosenMs, droppedMs, kept: sameIds(viewer.selection, [commander]) };
}

async function checkReclaim(ctx, place) {
  const { wreck, pick } = await featureAt(ctx.viewer, place);
  if (wreck < 0) return { wreck, ok: false, error: "no wreck drawn where the enemy died" };
  const keyed = await chooseReclaimAndCancel(ctx);
  const click = await rightClickOn(ctx, place);
  const reclaimedMs = await sinceClick("reclaiming", () => until(() => pick() !== wreck, FIGHT_MS));
  return {
    wreck,
    keyed,
    ...click,
    reclaimedMs,
    ok:
      click.command === CMD_RECLAIM &&
      reclaimedMs !== null &&
      keyed.chosenMs !== null &&
      keyed.droppedMs !== null &&
      keyed.kept,
  };
}

async function fightAndReclaim(ctx) {
  const { viewer, channel, commander } = ctx;
  const from = viewer.units.position(commander);
  const [x, z] = towardsMiddle(from, viewer.mapSize(), ENEMY_DISTANCE);
  const enemy = await giveEnemy(viewer, channel, [x, viewer.groundHeight(x, z), z]);
  if (enemy === null)
    return { attack: { ok: false, error: `no enemy unit appeared at ${x}, ${z}` } };
  const attack = await checkAttack(ctx, enemy);
  const reclaim = attack.ok ? await checkReclaim(ctx, attack.place) : { ok: false };
  return { attack, reclaim };
}

export async function checkActions({ viewer, hud, skirmish, channel }) {
  const own = () => viewer.units.ids().find((id) => viewer.units.team(id) === PLAYER_TEAM);
  if ((await until(() => own() !== undefined)) === null) return { error: "no unit of the player" };
  const commander = own();
  await framesPass(viewer, SETTLE_FRAMES);
  hud.select([commander]);
  await selectionHeld(viewer, channel, [commander]);
  const groups = await checkGroups(viewer, channel, commander);
  const idle = await checkIdleBuilder(viewer, channel, commander);
  const ctx = { viewer, hud, skirmish, channel, commander };
  const fought = await fightAndReclaim(ctx);
  await engineDoes(channel, ["cheat 0"]);
  globalThis.actionCheckStage = "done";
  const ok = groups.ok && idle.ok && fought.attack.ok && fought.reclaim?.ok;
  return { commander, groups, idle, ...fought, status: channel.status(), ok };
}
