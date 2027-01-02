// Whether this browser can record games, and how large ones.

import { engineMissing, needOf } from "../ui/engine-support.mjs";

const MB = 1e6;
const DOWNLOADS = 800 * MB; // the game's files, and room for the next map's
const RAW_PER_PLAYER_MINUTE = 10 * MB; // of a raw recording, in a large game
const MOST_PLAYERS = 16;
const LONGEST_MINUTES = 30;
const SMALL_GAME = { players: 4, minutes: LONGEST_MINUTES };
const LARGE_GAME_MEMORY_GB = 8; // the most some browsers tell

async function storageRoom(storage) {
  try {
    await storage.getDirectory(); // a private window of some browsers refuses
    const { quota, usage } = await storage.estimate();
    return quota - usage;
  } catch {
    return 0;
  }
}

// The most players whose raw recording fits beside the downloads.
const playersThatFit = (room) =>
  Math.floor((room - DOWNLOADS) / (RAW_PER_PLAYER_MINUTE * LONGEST_MINUTES));

function mostPlayers(room, deviceMemory) {
  const most = deviceMemory < LARGE_GAME_MEMORY_GB ? SMALL_GAME.players : MOST_PLAYERS;
  return Math.min(most, playersThatFit(room));
}

// The reason (texts.mjs REFUSED) this device cannot, or the games to ask for: {reason} or
// {players, minutes}. `device`: engineDevice's, with isolation.
export async function gamesFor(device, storage = navigator.storage) {
  if (device.coarse) return { reason: "phone" };
  const missing = engineMissing(device);
  if (missing) return { reason: needOf(missing) };
  const players = mostPlayers(await storageRoom(storage), device.deviceMemory);
  return players < 2 ? { reason: "storage" } : { players, minutes: LONGEST_MINUTES };
}
