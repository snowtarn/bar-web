// A game on BAR's server or a room by link, played on the skirmish page as a network client.
// How it differs from a local game:
//   setup card     none, the autohost's start script says who plays where
//   Ready          without a placed start readies at the box's centre, only the host may force
//   speed=, pause  not applied, BAR's keys ask the game server
//   checks         only ordercheck=1, the others need cheats
//   end screen     "Back to the room", no standings
//   our team       LuaUI's (sideOfPlayer), not the setup's team 0

import { ACTIONS } from "../../ui/problems.mjs";
import { contentBase, handedOver, workerHandover } from "../spectate/handover.mjs";

const AI_LABELS = { BARb: "BARbarian AI" };
const BEGUN_MS = 1000;
const QUIT_WAIT_MS = 3000; // for the engine to tell the game server it leaves

// null for a local skirmish. `ai` is null for a room joined as a player. Content comes from the
// hand-over's live store, with the site's store as fallback, since not all our maps are live.
export function netGameFrom(params, win = globalThis, site = null) {
  if (params.get("play") !== "1") return null;
  const online = handedOver(params, win);
  if (!online) throw new Error("play=1 is a game the online page hands over (net=parent)");
  const { game } = online;
  return {
    socket: game.socket,
    ai: params.get("ai"),
    byLink: game.byLink === true,
    room: typeof game.room === "string" ? game.room : null,
    online,
    request: { spectate: game.socket, play: true, handover: workerHandover(game) },
    source: { kind: "http", base: contentBase(game), ...siteFallbacks(site) },
  };
}

// Whether the page runs in the frame of a room or of the lobby.
export function inRoom(params, win = globalThis) {
  if (params.get("play") !== "1" && params.get("room") !== "host") return false;
  try {
    return win.parent !== win && Boolean(win.parent.barOnline);
  } catch {
    return false; // another origin's page
  }
}

function siteFallbacks(site) {
  if (site?.kind !== "http") return {};
  return { fallbacks: [site.base, ...(site.fallbacks ?? [])] };
}

// The map is not known before the engine has it.
export function netHeading(net) {
  if (net.byLink)
    return {
      title: "Play with friends",
      subtitle: "A room by link",
      lines: ["The game runs in the host's browser; yours joins it"],
    };
  const through = "through the relay";
  if (!net.ai)
    return {
      title: "Lobby",
      subtitle: "A game on BAR's server",
      lines: [`You joined this room as a player, ${through}`],
    };
  return {
    title: "Lobby",
    subtitle: `You against ${AI_LABELS[net.ai] ?? net.ai}`,
    lines: [`A private game on BAR's server, ${through}`],
  };
}

// The host may put the player on any team, so ask LuaUI.
export async function sideOfPlayer(source) {
  const { team, allyTeam } = JSON.parse(await source.request("startboxes"));
  if (!Number.isInteger(team) || !Number.isInteger(allyTeam))
    throw new Error("LuaUI did not say the player's team");
  return { team, allyTeam };
}

// A game on BAR's server may run on without us. The lobby stays in its room.
export async function leaveNetGame(net, { channel, engineDone }) {
  await quitEngine(channel, engineDone);
  await leaveOnServer(net.online);
  net.online.back();
}

const leaveOnServer = ({ lobby }) =>
  lobby.leaveGame().catch((error) => console.warn(`[net] leave: ${error.message}`));

async function quitEngine(channel, engineDone) {
  channel?.action(["quitforce"]);
  await Promise.race([engineDone, new Promise((resolve) => setTimeout(resolve, QUIT_WAIT_MS))]);
}

// Calls `then` once the game's first frame has passed. Also in a hidden tab. Returns its stop.
export function onceBegun(frame, then, { every = setInterval, stop = clearInterval } = {}) {
  const timer = every(() => {
    if (!(frame() > 0)) return;
    stop(timer);
    then();
  }, BEGUN_MS);
  return () => stop(timer);
}

// The room stays after a game, as BAR's rooms do.
export async function backToRoom(back, { channel, engineDone }) {
  await quitEngine(channel, engineDone);
  back();
}

// What the framing page calls its way back, a room unless it says otherwise.
export function backLabel(win = globalThis) {
  try {
    return win.parent.barOnline?.backLabel ?? ACTIONS.room;
  } catch {
    return ACTIONS.room; // another origin's page
  }
}

// The way out of a game that failed in a room's or the lobby's frame, null for any other game.
export function wayOut(params, win = globalThis) {
  if (!inRoom(params, win)) return null;
  const online = win.parent.barOnline;
  if (params.get("room") === "host" || online.game.byLink)
    return { label: backLabel(win), run: () => online.back() };
  const leave = async () => {
    await leaveOnServer(online);
    online.back();
  };
  return { label: ACTIONS.leaveGame, run: leave };
}

// The host's game failed: its friends' games end with it, though our page still says why.
export function endRoomGame(params, win = globalThis) {
  if (params.get("room") === "host" && inRoom(params, win)) win.parent.barOnline.lobby.ended();
}

// With room=host the parent room page hands over the setup and the room's socket.
export function roomHostFrom(params, win = globalThis) {
  if (params.get("room") !== "host") return null;
  let room;
  try {
    room = win.parent !== win ? win.parent.barRoom : undefined;
  } catch {
    room = undefined; // another origin's page
  }
  const host = room?.host;
  if (!host?.setup || typeof host.socket !== "string")
    throw new Error("room=host: this page hosts only in a room's frame");
  return {
    setup: host.setup,
    socket: host.socket,
    room,
    roomId: typeof host.room === "string" ? host.room : null,
    back: () => win.parent.barOnline?.back(),
    gameBegun: () => win.parent.barOnline?.lobby.gameBegun(),
    gameOver: () => win.parent.barOnline?.lobby.gameOver(),
  };
}
