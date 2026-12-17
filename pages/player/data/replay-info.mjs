// What a replay file says about itself: its id (the game id
// in the header, which is the id in BAR's replay links), its game version and its map.

import { hex } from "./bytes.mjs";
import { mapName, startScript } from "./demo.mjs";

const GAME_ID = { at: 280, length: 16 }; // DemoFileHeader::gameID

export function gameId(bytes) {
  return hex(bytes.subarray(GAME_ID.at, GAME_ID.at + GAME_ID.length));
}

export function gameVersion(script) {
  const found = /^\s*gametype\s*=\s*([^;]*);/im.exec(script);
  if (!found) throw new Error("no gametype in the replay's start script");
  return found[1].trim();
}

// A map name or archive file stem as BAR's map files are named: lower case, every character
// but a letter, a digit, ".", "-" or "_" an underscore ("Devil's Postpiles 1.1.1" ->
// devil_s_postpiles_1.1.1).
export const archiveStem = (name) => name.toLowerCase().replace(/[^a-z0-9._-]/g, "_");

// The map archive's file name as BAR's file service names it: "Isidis crack 1.1" -> isidis_crack_1.1.sd7.
export const mapFileName = (name) => `${archiveStem(name)}.sd7`;

// A map's archive as BAR's file service names it: the replay API's map file name in
// lower case (Iron_Isle_V1 is iron_isle_v1.sd7).
export const mapArchive = (fileName) => `${fileName.toLowerCase()}.sd7`;

// bytes: the unpacked demo (the .sdfz without its gzip).
export function replayInfoOf(bytes) {
  const script = startScript(bytes);
  const map = mapName(script);
  return { id: gameId(bytes), gameVersion: gameVersion(script), map, mapFile: mapFileName(map) };
}
