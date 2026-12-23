// A spectated battle in the viewer: a status line (how far behind the battle the engine is) and a
// button back to its room, or to the list for a battle watched from there. The lobby is the online page's: the viewer is its frame (net=parent,
// spectate/handover.mjs).

import { element } from "../../ui/dom.mjs";
import { ACTIONS } from "../../ui/problems.mjs";
import { handedOver } from "../spectate/handover.mjs";
import {
  behindLive,
  endedLive,
  endText,
  liveClock,
  liveEdge,
  liveShort,
  liveState,
  liveText,
  serverClock,
  stopText,
} from "../spectate/live-status.mjs";

const POLL_MS = 3000;

const GAME_FPS = 30;

// Whether the lobby has a room to go back to: a watch from the list has none.
const hasRoom = (state) => state?.phase !== "idle" && state?.kind !== "spectate";

export function startLiveWatch(here, body, online = handedOver(new URL(here).searchParams)) {
  const { lobby } = online;
  let state;
  const backText = () =>
    online.game?.byLink || hasRoom(state) ? ACTIONS.room : "Back to the battles";
  let readAt = performance.now();
  const edge = liveEdge();
  let pausedBy = null; // {paused, by}
  let server = null; // the game server's last frame and when it was heard: {frame, at}
  let moving = { frame: -1, live: false }; // the engine's last new frame, and whether it was live
  let gameOver = false; // LuaUI's GameOver
  let socketClosed = false;
  let stopped = false; // engine-watch.mjs
  const over = () => endText(state, gameOver, stopped);
  // The battle's game time {seconds(now), measured}, or undefined; once ended live, the server's last frame.
  const battleClock = () => {
    if (server && endedLive(state))
      return { seconds: () => server.frame / GAME_FPS, measured: true };
    if (endedLive(state)) return undefined;
    if (server) return { seconds: serverClock(server.frame, server.at), measured: true };
    const estimate = liveClock(state, readAt);
    return estimate && { seconds: estimate, measured: false };
  };
  const poll = () =>
    lobby
      .state()
      .then((answer) => {
        state = answer;
        readAt = performance.now();
      })
      .catch(() => {}); // a lobby that does not answer is no news
  const timer = setInterval(poll, POLL_MS);
  const where = ({ frame, fps, paused, sleep }) => {
    const battle = battleClock();
    const by = pausedBy?.paused === paused ? pausedBy.by : "";
    return {
      frame,
      fps,
      liveSeconds: battle?.seconds(performance.now()),
      measured: battle?.measured ?? false,
      edge: frame > 0 ? edge.see(sleep) : "unknown", // before the game the engine sleeps too
      pause: { paused, by },
      ended: endedLive(state),
    };
  };
  poll();
  const button = element("button", {
    id: "leave-battle",
    type: "button",
    textContent: "Leave battle",
  });
  button.onclick = async () => {
    await lobby.leaveGame().catch(() => {});
    online.back();
  };
  body.append(button);
  return {
    online, // the online page's hand-over
    async battle() {
      await poll();
      return state?.battle;
    },
    gameOver() {
      gameOver = true;
    },
    socketClosed() {
      socketClosed = true;
    },
    // The status text once the spectate is over, else undefined. `stalled`: engine-watch.mjs's stop text.
    ended(stalled) {
      stopped = Boolean(stalled);
      if (endedLive(state)) button.textContent = backText();
      return over();
    },
    pause(pause) {
      pausedBy = pause;
    },
    // Heard again with every publish, so only a new frame restarts its clock (replay-panels.mjs onServerFrame).
    serverFrame(frame) {
      if (server?.frame !== frame) server = { frame, at: performance.now() };
    },
    text({ frame, fps, paused = false, sleep = null }) {
      const ended = over();
      if (ended) {
        button.textContent = backText();
        return ended;
      }
      return liveText(where({ frame, fps, paused, sleep }));
    },
    // The playback bar's {short, full, live, liveFrame} (liveFrame: the battle's frame now, 0 when unknown), or null once over.
    bar({ frame, fps, paused = false, sleep = null }) {
      if (over()) return null;
      const args = where({ frame, fps, paused, sleep });
      const live = liveState(args).kind === "live";
      if (frame !== moving.frame) moving = { frame, live }; // where the engine was, while it moved
      return {
        short: liveShort(args),
        full: liveText(args),
        live,
        liveFrame: Math.round((args.liveSeconds ?? 0) * GAME_FPS),
      };
    },
    // Whether the engine skips its sleep after each frame (sleep-switch.mjs): while behind the
    // battle or its live time is unknown. At the live edge it paces itself all the same.
    skipSleep({ frame }) {
      if (over()) return false;
      if (endedLive(state)) return true;
      const battle = battleClock();
      if (!battle) return true;
      return behindLive({ frame, liveSeconds: battle.seconds(performance.now()) });
    },
    stoppedText(stopped) {
      const text = stopText(stopped, moving.live, socketClosed);
      if (text !== stopped) button.textContent = backText();
      return text;
    },
    stop() {
      clearInterval(timer);
      button.remove();
    },
  };
}
