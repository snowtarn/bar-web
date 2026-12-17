// How far behind a spectated battle the engine is, said honestly. A late join re-simulates at the
// engine's own pace, so its game time trails the battle's.
// The server's frame reports give the exact gap. The lobby's estimate counts from its "in game",
// which comes a minute or two before the players have loaded. The engine's sleep switch tells when
// it has no backlog, and wins only when the gap is within a loading time: a backlog still
// downloading also leaves the engine without one.

const GAME_FPS = 30;
const LIVE_WITHIN_SECONDS = 3; // closer than this is live
const CATCHING_UP_RATE = 1.05; // slower than this does not close the gap
const LOADING_SECONDS = 180; // the most the lobby's estimate may run ahead for the players' loading
const EDGE_READS = 8; // reads in a row with sleeps and no skip, 2 s at 250 ms

export function clock(seconds) {
  const whole = Math.max(0, Math.round(seconds));
  const s = String(whole % 60).padStart(2, "0");
  const m = Math.floor(whole / 60) % 60;
  const h = Math.floor(whole / 3600);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export function roughDuration(seconds) {
  return seconds < 90
    ? `about ${Math.round(seconds / 5) * 5 || 5} s`
    : `about ${Math.round(seconds / 60)} min`;
}

// Moves on with the page's clock for at most one report's interval, so a paused game stops there.
// `heardAt` in ms.
export function serverClock(frame, heardAt) {
  return (now) => frame / GAME_FPS + Math.min(Math.max(0, now - heardAt) / 1000, REPORT_SECONDS);
}

const REPORT_SECONDS = 6; // the server reports every 5 s, and a little

// Undefined when the lobby does not know the battle's start.
export function liveClock(state, receivedAt) {
  const base = state?.battle?.gameSeconds;
  if (base === undefined) return undefined;
  return (now) => base + (now - receivedAt) / 1000;
}

// When behind, the engine's sleep after each frame is switched off to catch up (engine:
// wasm/SleepSkip.cpp). Unknown live time is not behind here, though the viewer skips the sleep then too.
export function behindLive({ frame, liveSeconds }) {
  return liveSeconds !== undefined && liveSeconds - frame / GAME_FPS > LIVE_WITHIN_SECONDS;
}

// From the sleep switch's counts (viewer/sleep-switch.mjs): the engine skips its sleep only with a
// backlog, so a skip means behind and a run of sleeps means the edge. Still counts keep the answer.
export function liveEdge(reads = EDGE_READS) {
  let last = null;
  let calm = 0;
  let answer = "unknown";
  return {
    see(counts) {
      if (!counts) return answer;
      if (last && counts.skipped > last.skipped) [answer, calm] = ["behind", 0];
      else if (last && counts.slept > last.slept && ++calm >= reads) answer = "edge";
      last = counts;
      return answer;
    },
  };
}

export function pauseText(pause) {
  if (!pause?.paused) return "";
  return pause.by ? `paused by ${pause.by}` : "paused";
}

// kind: live, behind, slow (not catching up), catching-up (live time unknown), ended or unknown.
// `measured`: liveSeconds comes from the server, not the lobby's estimate.
export function liveState({ frame, fps, liveSeconds, measured = false, edge = "unknown", ended }) {
  const game = frame / GAME_FPS;
  const rate = fps / GAME_FPS;
  const pace = rate.toFixed(1);
  if (ended) {
    if (liveSeconds === undefined) return { kind: "ended", game, pace };
    return {
      kind: "ended",
      game,
      live: liveSeconds,
      behind: Math.max(0, liveSeconds - game),
      pace,
    };
  }
  const atEdge = !measured && edge === "edge";
  const gapIsLoading = liveSeconds === undefined || liveSeconds - game <= LOADING_SECONDS;
  if (atEdge && gapIsLoading) return { kind: "live", game, pace };
  if (liveSeconds === undefined)
    return { kind: !measured && edge === "behind" ? "catching-up" : "unknown", game, pace };
  const behind = liveSeconds - game;
  if (behind <= LIVE_WITHIN_SECONDS) return { kind: "live", game, pace };
  if (rate < CATCHING_UP_RATE) return { kind: "slow", game, live: liveSeconds, behind, pace };
  // the pace falls as the game grows, so the time to go is only that of the pace now
  const togo = behind / (rate - 1);
  return { kind: "behind", game, live: liveSeconds, behind, pace, togo };
}

export function liveText(args) {
  const paused = pauseText(args.pause);
  const text = fullText(liveState(args));
  return paused ? `${paused} · ${text}` : text;
}

function fullText({ kind, game, live, behind, pace, togo }) {
  const time = `game time ${clock(game)}`;
  if (kind === "ended" && live === undefined)
    return `${time}, the battle has ended, playing the rest`;
  if (kind === "ended")
    return `${time} of ${clock(live)}, the battle has ended, ${clock(behind)} left to watch`;
  if (kind === "live") return `live, ${time}`;
  if (kind === "catching-up") return `${time}, catching up at x${pace}`;
  if (kind === "unknown") return `${time} at x${pace}, live time unknown`;
  const head = `${time} of ${clock(live)}, ${clock(behind)} behind live`;
  if (kind === "slow") return `${head}, at x${pace}: not catching up`;
  return `${head}, catching up at x${pace}: ${roughDuration(togo)} at this pace`;
}

// For the playback bar's readout.
export function liveShort(args) {
  const paused = args.pause?.paused ? "Paused · " : "";
  return paused + shortText(liveState(args));
}

function shortText({ kind, game, live, behind, pace, togo }) {
  if (kind === "ended")
    return live === undefined ? "Ended · playing the rest" : `Ended · ${clock(behind)} left`;
  if (kind === "live") return `Live · ${clock(game)}`;
  if (kind === "catching-up") return `${clock(game)} · catching up ×${pace}`;
  if (kind === "unknown") return `${clock(game)} · ×${pace}`;
  if (kind === "slow") return `${clock(behind)} behind · ×${pace}`;
  return `${clock(behind)} behind · ×${pace} · ~${roughDuration(togo).replace("about ", "")}`;
}

// The game server is gone, but a spectator behind live still has the rest to play: the server sent
// it all before it went.
export function endedLive(state) {
  return state?.phase === "idle" && state.ended === "battle-ended";
}

// At the live edge a stop means the server stopped sending frames, likely at the game's end: the
// lobby tells the end only once the server closes the game, maybe minutes later. The engine does
// not time out on a quiet server (spectate.mjs networkClientSettings), so after a closed socket
// the stop is the connection's.
export function stopText(stopped, live, socketClosed = false) {
  if (!stopped) return stopped;
  if (socketClosed) return "The connection to the game closed before its end.";
  if (!live) return stopped;
  return "No new frames from the game. It has most likely ended.";
}

const BATTLE_ENDED = "the battle has ended";

// Undefined while the spectate goes on. `gameOver`: LuaUI's GameOver. A battle ended live is over
// for the page only once its engine has played the end or stopped.
export function endText(state, gameOver = false, stopped = false) {
  if (state?.phase === "failed") return `could not spectate: ${state.error}`;
  if (gameOver) return BATTLE_ENDED;
  if (state?.phase !== "idle") return undefined;
  if (endedLive(state)) return stopped ? BATTLE_ENDED : undefined;
  return "you have left the battle";
}
