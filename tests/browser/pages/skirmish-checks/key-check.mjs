// The skirmish's input latency check (keycheck=1): the page's own input path driven with DOM key
// and pointer events, each timed from the event to what it changes, ROUNDS times:
//   selectKey   Escape with the commander selected: until the engine's selection is empty
//   commandKey  Grid's attack key (A) with the commander selected: until the page shows the
//               command's hint; commandDrop: Escape, until the hint is gone
//   gridKey     Grid's first category key (Z): until BAR's grid menu publishes a new draw list;
//               gridLeave: Escape, until the next one
//   click       a right click on the ground near the commander: until the engine applied the order
//   move        a pointer move over the game: until LuaUI took it (the UI bridge's input count)
// and the engine's draw tick rate while idle (LuaUI's drawn panels a second). Times are
// milliseconds as p50, p90, p99 and max, polled on a message channel (well under a millisecond).
// The check reads only what every version of the page has (the command and UI channels, the
// hint, the panels' report), so the same check measures the page-side keymap and the engine's.

import { PLAYER_TEAM } from "../../../../pages/player/skirmish/setup.mjs";

export const ROUNDS = 40;
const WAIT_MS = 5000;
const GAP_MS = 120; // between rounds: no key repeats, no two rounds in one engine tick
const RATE_MS = 5000;

// A turn of the event loop without the timer's clamp.
function tick() {
  const { port1, port2 } = new MessageChannel();
  return new Promise((resolve) => {
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Milliseconds from `started` until `condition` holds (null: not within the wait).
async function until(condition, started = performance.now()) {
  while (!condition()) {
    if (performance.now() - started > WAIT_MS) return null;
    await tick();
  }
  return performance.now() - started;
}

function press(key, code) {
  const init = { key, code, bubbles: true, cancelable: true };
  globalThis.dispatchEvent(new KeyboardEvent("keydown", init));
  globalThis.dispatchEvent(new KeyboardEvent("keyup", init));
}

// Timed: `act` at the start, then until `condition`.
async function timed(act, condition) {
  const started = performance.now();
  act();
  return until(condition, started);
}

// p50, p90, p99 and max of `times` (ms, two decimals), and how many there were and failed.
export function percentiles(times) {
  const got = times.filter((t) => t !== null).sort((a, b) => a - b);
  const at = (q) => got[Math.min(got.length - 1, Math.ceil(q * got.length) - 1)] ?? null;
  const round = (v) => (v === null ? null : Math.round(v * 100) / 100);
  return {
    n: got.length,
    failed: times.length - got.length,
    p50: round(at(0.5)),
    p90: round(at(0.9)),
    p99: round(at(0.99)),
    max: round(got.at(-1) ?? null),
  };
}

const sameIds = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);

async function selectCommander({ channel }, commander) {
  channel.select([commander]);
  await until(() => sameIds(channel.engineSelection() ?? [], [commander]));
  await sleep(GAP_MS);
}

const hintShown = () => (document.querySelector(".command-hint")?.textContent ?? "") !== "";

async function rounds(n, one) {
  const runs = [];
  for (let i = 0; i < n; i++) runs.push(await one(i));
  return runs;
}

async function selectKey(ctx) {
  const { channel, commander } = ctx;
  return rounds(ctx.n, async () => {
    await selectCommander(ctx, commander);
    return timed(
      () => press("Escape", "Escape"),
      () => (channel.engineSelection() ?? [commander]).length === 0,
    );
  });
}

async function commandKey(ctx) {
  const chosen = [];
  const dropped = [];
  await selectCommander(ctx, ctx.commander);
  for (let i = 0; i < ctx.n; i++) {
    chosen.push(await timed(() => press("a", "KeyA"), hintShown));
    await sleep(GAP_MS);
    dropped.push(
      await timed(
        () => press("Escape", "Escape"),
        () => !hintShown(),
      ),
    );
    await sleep(GAP_MS);
  }
  return { chosen, dropped };
}

async function gridKey(ctx) {
  const { ui } = ctx;
  const published = () => ui.status().published;
  const opened = [];
  const left = [];
  await selectCommander(ctx, ctx.commander);
  for (let i = 0; i < ctx.n; i++) {
    const before = published();
    opened.push(
      await timed(
        () => press("z", "KeyZ"),
        () => published() > before,
      ),
    );
    await sleep(GAP_MS);
    const open = published();
    left.push(
      await timed(
        () => press("Escape", "Escape"),
        () => published() > open,
      ),
    );
    await sleep(GAP_MS);
  }
  return { opened, left };
}

async function click(ctx) {
  const { channel, skirmish, viewer, commander } = ctx;
  await selectCommander(ctx, commander);
  const p = viewer.units.position(commander);
  const s = viewer.screenPoint(p[0] + 64, p[1], p[2] + 64);
  const at = [s.x / viewer.pixelRatio, s.y / viewer.pixelRatio];
  const keys = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false };
  return rounds(ctx.n, async () => {
    const result = await timed(
      () => skirmish.rightClickAt(at, keys),
      () => channel.settled(),
    );
    await sleep(GAP_MS);
    return result;
  });
}

async function move(ctx) {
  const { canvas, ui, skirmish } = ctx;
  const box = canvas.getBoundingClientRect();
  const sent = () => skirmish.ui.report().inputLines;
  return rounds(ctx.n, async (i) => {
    const at = { clientX: box.left + 200 + (i % 2) * 40, clientY: box.top + 300, bubbles: true };
    const result = await timed(
      () => canvas.dispatchEvent(new PointerEvent("pointermove", at)),
      () => ui.status().inputTaken >= sent(),
    );
    await sleep(GAP_MS);
    return result;
  });
}

// LuaUI's drawn panels a second, over RATE_MS.
async function drawRate(ui) {
  const from = ui.status().drawn;
  await sleep(RATE_MS);
  return ((ui.status().drawn - from) * 1000) / RATE_MS;
}

function summary(raw) {
  return Object.fromEntries(Object.entries(raw).map(([name, times]) => [name, percentiles(times)]));
}

export async function checkKeys({ viewer, skirmish, channel, ui, canvas, n = ROUNDS }) {
  const commander = viewer.units.ids().find((id) => viewer.units.team(id) === PLAYER_TEAM);
  if (commander === undefined) return { ok: false, error: "no unit of the player" };
  const ctx = { viewer, skirmish, channel, ui, canvas, commander, n };
  const drawsPerSecond = await drawRate(ui);
  const command = await commandKey(ctx);
  const grid = await gridKey(ctx);
  const raw = {
    selectKey: await selectKey(ctx),
    commandKey: command.chosen,
    commandDrop: command.dropped,
    gridKey: grid.opened,
    gridLeave: grid.left,
    click: await click(ctx),
    move: await move(ctx),
  };
  const times = summary(raw);
  const ok = Object.values(times).every((t) => t.failed === 0);
  const features = skirmish.report();
  return { ok, drawsPerSecond, times, features: { keys: features["engine-keys"] ?? null } };
}
