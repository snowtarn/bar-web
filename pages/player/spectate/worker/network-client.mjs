// A game on a game server, handed over by the online page (spectate/handover.mjs): the relay's
// game WebSocket, our start script and the battle's game version and map. The engine then runs as
// a network client (no --only-local): its UDP socket is Emscripten's SOCKFS, whose datagrams go
// over the relay's game socket. Without a replay to take the content from, the game version and
// the map are the battle's as the lobby names them (a client's start script names neither),
// fetched by name from the content source (the relay's content store).

import { archiveStem } from "../../data/replay-info.mjs";

// The engine module's SOCKFS settings: every datagram socket goes to the game socket.
export function websocketConfig(socketUrl) {
  return { websocket: { url: socketUrl, subprotocol: "binary" } };
}

// The engine settings of a network client. The engine ends the game when no datagram has come
// for NetworkTimeout (120 s), and before that tries to reconnect every second from
// ReconnectTimeout (15 s). Both count from the last datagram, not from the last frame simulated:
// a spectator that catches up slower than the battle runs holds minutes of frames when the
// battle ends and its server goes quiet, so the engine "lost the connection" with its backlog
// still to play, and that false end took the place of the real one, at the server's quit message
// after the backlog (a 60-minute 8v8 ended so, 17 minutes behind). Without the timeout the game
// ends there. A relay socket that closes is told by the page instead (sim-worker.mjs).
export function networkClientSettings() {
  return { NetworkTimeout: "0", ReconnectTimeout: "0" };
}

// The lobby's {game, map} of a spectated battle, in the shape of a skirmish setup's
// (replay-content.mjs gameContent): the map's archive as BAR names it.
export function spectatedGame(battle) {
  const { game, map } = battle ?? {};
  if (typeof game !== "string" || !game || typeof map !== "string" || !map)
    throw new Error("the lobby names no game version and map for this battle");
  return { game, map: { name: map, fileName: archiveStem(map) } };
}
