// Watching the running game of a room by link. Its game server is the host's engine, which takes
// anyone its start script does not name as a spectator and sends them the game from its start.
// (engine: CGameServer::BindConnection)
//   begun   the game's first frame has passed. A spectator still loading before it would hold up
//           the players' start. (engine: CGameServer::CheckForGameStart)
//   watch   the host lets people watch
//   entries how many came to watch it, each a new name to the game server, also of the same person

import { freeName } from "./link-room.mjs";

// Each one's catching up takes up to 64 KB/s of the host's upload (engine: LinkOutgoingBandwidth).
export const MAX_WATCHERS = 6;
// The engine's player table has 251 rows, and keeps everyone who ever came.
const MAX_ENTRIES = 150;
// The game server puts this before a spectator's name.
const SPECTATOR_MARK = "~";

const isOpen = (state) => Boolean(state.running && state.begun && state.watch);

const isFull = (state) =>
  state.members.filter((m) => m.watching).length >= MAX_WATCHERS || state.entries >= MAX_ENTRIES;

// What the public list is told of it.
export const watchListing = (state) => (isOpen(state) ? { watch: true } : {});

// What the room offers `member` of its running game.
export function watchOffer(state, member) {
  if (!isOpen(state) || member?.kind !== "spectator") return {};
  return isFull(state) && !member.watching ? { watchFull: true } : { watchable: true };
}

const withMember = (state, peer, change) => ({
  ...state,
  members: state.members.map((m) => (m.peer === peer ? { ...m, ...change } : m)),
});

// Friend `peer` into the game, which knows `names`: the room after it, the name for its start
// script and the one the game shows. Null when the room does not let it in.
export function watcherIn(state, peer, names) {
  const member = state.members.find((m) => m.peer === peer);
  if (!watchOffer(state, member).watchable) return null;
  const name = freeName(names, member.name);
  const entries = state.entries + 1;
  const after = { ...withMember(state, peer, { watching: true }), entries };
  return { state: after, name, shown: SPECTATOR_MARK + name };
}

export const watcherOut = (state, peer) => withMember(state, peer, { watching: false });

export const begunGame = (state) => (state.running ? { ...state, begun: true } : state);

export function endedGame(state) {
  const members = state.members.map(({ watching: _, ...m }) => m);
  return { ...state, members, running: false, begun: false, over: Boolean(state.quick) };
}

// A watched game as the viewer reads its lobby (viewer/live-watch.mjs). `game`: the number of the
// room's game watched, as the room may start another one meanwhile.
export function watchedState(state, game) {
  const battle = { title: state.title, map: state.map.name };
  const on = state.running && state.games === game;
  return on
    ? { phase: "ready", kind: "join", battle }
    : { phase: "idle", kind: "join", battle, ended: "battle-ended" };
}
