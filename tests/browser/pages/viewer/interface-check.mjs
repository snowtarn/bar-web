// The shared interface's checks on a page that runs an engine (or the
// synthetic page's stand-in). Each control is used as a click would
// use it (the element's own click()), and judged by what the engine side or
// the interface reports back (judgeInterface in interface-judge.mjs):
//   bar:      the playback bar shows and its time advances while playing
//   panels:   each panel's button closes and opens it
//   seek:     forward, the engine reaches the frame and frames are drawn on the way,
//             then the speed and pause state before return; back, the restart
//             notice names the time and "Stay here" leaves the engine where it was
//   graphs:   the graphs' data grows with the game, never past the frame simulated
//   landing:  seeks forward while playing and while paused: the frame shown once the
//             engine has settled is the frame asked for, within a few frames
//   follow:   following a player's camera moves the camera to where it was at the
//             frame shown, measured paused (when the replay file was read and has cameras)
// engineUi: what engine-ui.mjs mountEngineUi returns.

import { intensity } from "../../../../pages/player/ui/graph/model.mjs";
import { cameraAt } from "../../../../pages/player/ui/player-model.mjs";
import { frames, seconds, until } from "../../../../pages/player/viewer/waits.mjs";
import { clock } from "../../../../pages/ui/clock.mjs";
import { judgeInterface } from "./interface-judge.mjs";
import { askPlayback } from "./session.mjs";

const PANELS = ["minimap", "players", "unit"];
const SEEK_TIMEOUT_MS = 120_000;
const PAUSED_SETTLE_S = 1.5; // for a frame already sent to play out

async function barCheck(ui, transport) {
  ui.ctx.bar.poke();
  const shown = await until(() => document.documentElement.dataset.bar === "shown", 5_000);
  const time = () => ui.ctx.bar.ui.time.textContent;
  const before = time();
  const frame = transport.frame();
  await seconds(1.5);
  return { shown, before, after: time(), framesPlayed: transport.frame() - frame };
}

async function panelCheck(ui) {
  const out = {};
  for (const name of PANELS) {
    const panel = ui.ctx.panels[name];
    const was = panel.open;
    panel.handle.click();
    const toggled = panel.open;
    panel.handle.click();
    out[name] = { was, toggled, back: panel.open };
  }
  return out;
}

async function seekForward(transport, viewer, gameSeconds) {
  const from = transport.simFrame();
  const target = Math.min(transport.last - 30, from + gameSeconds * transport.perSecond);
  if (target <= from) return { skipped: "too near the end" };
  const before = { speed: viewer.playback.wantedSpeed, paused: viewer.playback.paused };
  const seeksBefore = transport.seeks.length;
  await transport.seek(target);
  const under = transport.seeking !== null;
  await until(() => transport.seeking === null, SEEK_TIMEOUT_MS);
  const seek = transport.seeks[seeksBefore] ?? null;
  await until(
    () => viewer.playback.wantedSpeed === before.speed && viewer.playback.paused === before.paused,
    10_000,
  );
  const after = { speed: viewer.playback.wantedSpeed, paused: viewer.playback.paused };
  return { from, target, under, seek, before, after };
}

async function seekBack(transport, notice) {
  const from = transport.simFrame();
  const target = Math.max(0, from - 60 * transport.perSecond);
  if (from - target < 2 * transport.perSecond) return { skipped: "too near the start" };
  await transport.seek(target);
  const box = document.getElementById("restart");
  const shown = !box.hidden && notice.frame === target;
  const text = box.textContent;
  box.querySelector(".stay").click();
  await seconds(0.5);
  return {
    from,
    target,
    shown,
    namesTime: text.includes(clock(target)),
    closed: box.hidden,
    engineFrameAfter: transport.simFrame(),
    seeking: transport.seeking !== null,
  };
}

// Where a seek lands: the engine's state as the seek is asked for, a seek
// `ahead` frames forward, and the frame the engine is at once it has settled
// (what is shown after the seek), for the playback the page was in.
async function seekLanding(transport, viewer, { paused, ahead }) {
  await askPlayback(viewer, { speed: 1, paused }, () => transport.setPlayback(1, paused));
  await seconds(0.5);
  const target = transport.simFrame() + ahead;
  const seeksBefore = transport.seeks.length;
  await transport.seek(target);
  await until(() => transport.seeking === null, SEEK_TIMEOUT_MS);
  const shown = transport.frame();
  await seconds(PAUSED_SETTLE_S);
  const settled = paused ? viewer.playback.frame : null;
  return { paused, target, shown, settled, seek: transport.seeks[seeksBefore] ?? null };
}

async function seekLandings(transport, viewer) {
  // Short seeks: the game goes on while the checks run, and every frame a seek skips is a
  // frame less before the replay ends.
  const cases = [
    { paused: false, ahead: 150 },
    { paused: true, ahead: 150 },
    { paused: true, ahead: 60 },
    { paused: false, ahead: 30 },
    { paused: true, ahead: 12 },
  ];
  const before = { speed: viewer.playback.wantedSpeed, paused: viewer.playback.paused };
  const out = [];
  for (const c of cases) out.push(await seekLanding(transport, viewer, c));
  await askPlayback(viewer, before, () => transport.setPlayback(before.speed, before.paused));
  return out;
}

function graphCheck(live, transport) {
  const stats = live.result();
  const bins = stats.unitsAlive.map((s) => s.length);
  // the drawn curve in 100 columns: none after the column of the frame simulated
  const columns = 100;
  const simulated =
    (transport.simFrame() - stats.frames.first) / (stats.frames.last - stats.frames.first);
  const after = Math.ceil(simulated * columns) + 1;
  return {
    curveAfterSimulated: intensity(stats, columns)
      .slice(after)
      .filter((v) => v > 0).length,
    teams: stats.teams.length,
    bins,
    damageBins: stats.damageTaken.map((s) => s.length),
    lastBinAllowed: Math.floor(transport.simFrame() / stats.binFrames) + 1,
    chat: stats.chat.length,
    events: stats.events.length,
  };
}

async function followCheck(ui, viewer, transport) {
  const cameras = ui.ctx.cameras;
  const player = cameras?.players.find((p) => (cameras.samples[p.player]?.length ?? 0) > 0);
  if (!player) return { skipped: cameras ? "no player's camera has samples" : "no cameras" };
  // Paused: playing, the frame shown moves on between the camera's write and this reading of
  // it, under load by far more game time than the camera may be off.
  const before = { speed: viewer.playback.wantedSpeed, paused: viewer.playback.paused };
  await askPlayback(viewer, { speed: 1, paused: true }, () => transport.setPlayback(1, true));
  await seconds(PAUSED_SETTLE_S);
  ui.ctx.followCamera(player.player);
  await frames(2); // the interface writes the camera once a frame
  const expected = cameraAt(cameras.samples[player.player], transport.frame());
  const c = viewer.camera;
  const off = Math.hypot(c.target[0] - expected.x, c.target[2] - expected.z);
  ui.ctx.followCamera(null);
  await askPlayback(viewer, before, () => transport.setPlayback(before.speed, before.paused));
  return { player: player.player, off: Math.round(off), distance: Math.round(c.distance) };
}

export async function checkInterface(engineUi, viewer, { seekSeconds = 20 } = {}) {
  const { ui, transport, notice, live } = engineUi;
  const result = {
    bar: await barCheck(ui, transport),
    panels: await panelCheck(ui),
    seekForward: await seekForward(transport, viewer, seekSeconds),
    seekBack: await seekBack(transport, notice),
    seekLandings: await seekLandings(transport, viewer),
    graphs: graphCheck(live, transport),
    side: await Promise.race([engineUi.side, seconds(10).then(() => ({ pending: true }))]),
    follow: await followCheck(ui, viewer, transport),
  };
  return { ...result, problems: judgeInterface(result) };
}

// The playback controls as a user uses them (session.mjs's playback round trip):
// the gear menu's speed buttons and the play button; the speed from before is
// set back through the transport (it need not be one of the menu's).
export function interfaceControls(engineUi) {
  const { ui, transport } = engineUi;
  const bar = ui.ctx.bar;
  return {
    setSpeed(speed) {
      bar.ui.gear.click();
      const choice = [...bar.ui.menu.querySelectorAll("button")].find(
        (b) => b.textContent === `×${speed}`,
      );
      if (!choice) throw new Error(`the gear menu has no speed ×${speed}`);
      choice.click();
      bar.closeMenu();
    },
    togglePause: () => bar.ui.play.click(),
    resume(speed) {
      bar.ui.play.click();
      transport.setPlayback(speed, false);
    },
  };
}
