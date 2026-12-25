// BAR's lobby in the lobby page: tools/bar-net's page lobby logged in over the relay's /lobby,
// with the page's hooks for game content, engine connection and the kept private room.

import {
  logIn,
  newClientId,
  openRelayLink,
  passwordHash,
} from "../../../tools/bar-net/dist/web/index.js";
import { DEFAULT_RELAY } from "../../shared/online-use.mjs";
import { tabStorage } from "../../shared/storage.mjs";
import { PingSamples, trackPings } from "../../usage/ping-summary.mjs";
import { AIS } from "../skirmish/setup.mjs";
import { lobbyRequest, withOpponents } from "./lobby-opponents.mjs";
import { clientIdOf } from "./login.mjs";
import { gameSocketOf, LIVE_CONTENT, relayContent } from "./relay-client.mjs";

// BAR's lobby shows this to nobody else.
const LOBBY_NAME = "SpectatorClient 0.1";
const MANAGER = "Host[EU1]";
// manager= (testers): the cluster manager rooms are asked of, such as Host[NG1].
// Another cluster's rooms may run another engine version.
const MANAGER_NAME = /^Host\[[A-Za-z0-9]{1,16}\]$/;

export function checkedManager(name) {
  if (!MANAGER_NAME.test(name)) throw new Error(`not a cluster manager: ${name}`);
  return name;
}
const ROOM_KEY = "bar-online.room";

export { passwordHash };

// Keeps our private room's password for a later attempt: the manager gives it only once.
export function sessionKeeper(storage = tabStorage()) {
  return {
    save: (room) => storage.setItem(ROOM_KEY, JSON.stringify(room)),
    load: () => JSON.parse(storage.getItem(ROOM_KEY) ?? "null") ?? undefined,
  };
}

// The statistics' name of the relay a connection goes through.
export const viaOf = (relay) => (relay === DEFAULT_RELAY ? "relay" : "own_relay");

// The lobby's round trips (PING to PONG), told once a minute (a page has one lobby at a time).
const lobbyPings = new PingSamples();
let stopLobbyPings = null;

function timeLobby(link, relay) {
  stopLobbyPings?.();
  stopLobbyPings = trackPings("lobby", viaOf(relay), lobbyPings);
  link.onRoundTrip = (ms) => lobbyPings.add(ms);
}

// Rejects with the lobby's answer, such as "login failed: DENIED ...", and its `reason` (login.mjs
// LOGIN_PROBLEMS). `onPrepared` runs once the relay has a battle's game and map.
export async function connectLobby(
  relay,
  { user, hash },
  frame,
  engines,
  { onPrepared, manager = MANAGER } = {},
) {
  checkedManager(manager);
  let progress = null;
  const content = relayContent(relay);
  const link = await openRelayLink(relay, (line) => console.debug(`[lobby] ${line}`));
  timeLobby(link, relay);
  const lobby = await logIn(
    link,
    { user, passwordHash: hash, clientId: clientIdOf(newClientId) },
    {
      lobbyName: LOBBY_NAME,
      engineVersions: engines,
      ais: AIS,
      manager,
      prepare: async (battle) => {
        progress = null;
        await content.ensure({ game: battle.gameName, map: battle.mapName }, (text) => {
          progress = text;
        });
        progress = null;
        onPrepared?.({ game: battle.gameName, map: battle.mapName });
      },
      connections: () => (frame.connected() ? 1 : 0),
      keeper: sessionKeeper(),
      log: (line) => console.debug(`[lobby] ${line}`),
      event: (kind, data) => console.info(`[lobby] ${kind}`, JSON.stringify(data ?? {})),
    },
  );
  return {
    base: relay,
    user: lobby.user,
    ended: lobby.ended,
    loggedOutByServer: lobby.loggedOutByServer,
    battles: lobby.battles,
    state: async () => ({ ...(await lobby.state()), progress }),
    spectate: lobby.spectate,
    create: lobby.create,
    change: (request) => lobby.change(lobbyRequest(request)),
    join: lobby.join,
    rejoin: lobby.rejoin,
    knowStart: lobby.knowStart,
    ready: lobby.ready,
    start: lobby.start,
    leave: lobby.leave,
    leaveGame: lobby.leaveGame,
    logout: lobby.logout,
    room: (since) => withOpponents(lobby.room(since), AIS),
    setStatus: lobby.setStatus,
    vote: lobby.vote,
    say: lobby.say,
    gameOf: (routeId) => gameOf(relay, lobby.route(routeId)),
  };
}

// What the game frame hands the engine's page (handover.mjs).
export function gameOf(relay, route) {
  if (!route) return null;
  return {
    socket: gameSocketOf(relay, route),
    script: route.script,
    battle: JSON.parse(route.battle),
    content: LIVE_CONTENT,
  };
}
