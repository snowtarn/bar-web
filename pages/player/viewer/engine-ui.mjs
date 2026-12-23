// The shared interface (pages/player/ui) on the engine viewer: the playback bar over the engine
// (engine-transport.mjs), graphs filled in as the game is simulated (player/data/live-stats.mjs),
// and chat, cameras and cursors from the replay file (player/data/replay-messages.mjs).
// cameraKeys: the keys the camera is on (CAMERA_KEYS, or PLAY_CAMERA_KEYS in a skirmish).
// ends: the replay ends on lastFrame() (a recorded one), where it is paused.
// replay: a promise of the gunzipped replay file (or null: no chat, no cameras).
// sound: false for none; else the engine's Sound events are played, each read() on first use.
// engineData: the features can ask the running game (features/game-data.mjs).
// about: {snapshot(), rendererLabel} (about-snapshot.mjs), or none.

import { CAMERA_KEYS } from "../../../renderer/ts/scene/dist/index.js";
import { ReplayFileCursors } from "../cursors/source.mjs";
import { LiveStats, liveFeeder } from "../data/live-stats.mjs";
import { replayMessages } from "../data/replay-messages.mjs";
import { mountSound } from "../sound/mount-sound.mjs";
import { sideData } from "../ui/message-model.mjs";
import { mountRestartNotice } from "../ui/restart-notice.mjs";
import { EngineTransport } from "./engine-transport.mjs";
import { mountPlayerInterface } from "./page-shell.mjs";

const FEED_MS = 250; // how often the graphs' data is read from the interface
const END_MS = 100; // how often a replay's end is looked for
const GRAPH_MS = 1000; // how often the graphs are redrawn with what is new

async function loadSide(viewer, replay, live, ui) {
  const bytes = await replay;
  if (!bytes) return { chat: 0, cameraPlayers: 0, cameraSamples: 0, note: "no replay file" };
  const messages = replayMessages(bytes);
  while (!viewer.players()) await new Promise((r) => setTimeout(r, FEED_MS));
  const side = sideData(messages, viewer.players());
  live.setChat(side.chat);
  ui.setCameras(side.cameras);
  ui.setCursors(new ReplayFileCursors(messages));
  const samples = Object.values(side.cameras.samples).reduce((n, s) => n + s.length, 0);
  return {
    chat: side.chat.length,
    cameraPlayers: side.cameras.players.length,
    cameraSamples: samples,
    cursorSamples: messages.cursors.length / 4,
    clicks: messages.commands.length + messages.marks.length,
  };
}

// The engine's sounds (no stream to wait for: a forward seek runs fast, and nothing plays at
// such speeds) and BAR's music, whose widget hears its track's position by `sendMusic`.
function engineSound(viewer, read, sendMusic) {
  return mountSound(viewer, {
    read,
    sendMusic,
    phone: matchMedia("(pointer: coarse)").matches,
  });
}

export function mountEngineUi({
  viewer,
  hud,
  canvas,
  cameraKeys = CAMERA_KEYS,
  read = (path) => viewer.findAsset(path),
  lastFrame,
  ends = false,
  replay,
  restart,
  sound = true,
  sendMusic = () => {},
  quality = null,
  renderer = null,
  resolution = null,
  about = {},
  liveBar = null,
  say = null,
  helpMode = null,
  self = null,
  engineData = false,
}) {
  const notice = mountRestartNotice(document.body, { restart });
  const transport = new EngineTransport(viewer, {
    lastFrame,
    ends,
    readOnly: liveBar !== null, // a battle watched live: no pause, speed or seek
    onBackward: (frame) => notice.ask(frame),
  });
  const endTimer = setInterval(() => transport.holdEnd(), END_MS);
  const soundControl = sound ? engineSound(viewer, read, sendMusic) : null;
  const ui = mountPlayerInterface(viewer, hud, canvas, {
    sound: soundControl,
    cameraKeys,
    quality,
    renderer,
    resolution,
    ...about,
    engineData,
    transport,
    live: liveBar,
    say,
    helpMode,
    self,
  });
  const live = new LiveStats({ lastFrame: () => transport.last });
  const feed = liveFeeder(
    {
      teams: () => viewer.teams,
      teamStates: () => viewer.teamStates(),
      teamStatistics: () => viewer.teamStatistics(),
      gameEvents: (from) => viewer.gameEvents(from),
    },
    live,
  );
  const feedTimer = setInterval(feed, FEED_MS);
  let drawn = -1;
  const graphTimer = setInterval(() => {
    if (live.version === drawn) return;
    drawn = live.version;
    ui.setStats(live.result());
  }, GRAPH_MS);
  const side = loadSide(viewer, replay, live, ui).catch((e) => ({ error: `${e?.message ?? e}` }));
  return {
    ui,
    transport,
    live,
    notice,
    side,
    sound: soundControl,
    stop() {
      clearInterval(feedTimer);
      clearInterval(endTimer);
      clearInterval(graphTimer);
      ui.stop();
    },
  };
}
