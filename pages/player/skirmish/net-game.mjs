// A game on BAR's server or a room by link, played on the skirmish page as a network client.
// How it differs from a local game:
//   setup card     none, the autohost's start script says who plays where
//   Ready          without a placed start readies at the box's centre, only the host may force
//   speed=, pause  not applied, BAR's keys ask the game server
//   checks         only ordercheck=1, the others need cheats
//   end screen     "Back to the room", no standings
//   our team       LuaUI's (sideOfPlayer), not the setup's team 0

import { contentBase, handedOver, workerHandover } from "../spectate/handover.mjs";

const AI_LABELS = { BARb: "BARbarian AI" };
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

export async function leaveNetGame(net, { channel, engineDone }) {
  await quitEngine(channel, engineDone);
  await net.online.lobby.leave().catch((error) => console.warn(`[net] leave: ${error.message}`));
  net.online.back();
}

async function quitEngine(channel, engineDone) {
  channel?.action(["quitforce"]);
  await Promise.race([engineDone, new Promise((resolve) => setTimeout(resolve, QUIT_WAIT_MS))]);
}

// The room stays after a game, as BAR's rooms do.
export async function backToRoom(back, { channel, engineDone }) {
  await quitEngine(channel, engineDone);
  back();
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
  };
}
