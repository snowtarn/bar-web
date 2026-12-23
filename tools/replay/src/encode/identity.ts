// A replay's identity, from the file itself: the game id in the demo header
// (which is the id in BAR's replay links), the engine version it was recorded
// with, the game and map from its start script, and the file's hash.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { gunzipSync } from "node:zlib";
import { engineVersion, startScript } from "../../../../pages/player/data/demo.mjs";
import { sha256Hex } from "../common/hash.ts";
import { cString } from "./block-tables.ts";

export interface ReplayIdentity {
  id: string;
  fileName?: string; // a game recorded live has no file
  sha256?: string;
  engineVersion: string;
  gameVersion: string;
  map: string;
}

const MAGIC = "spring demofile";
const GAME_ID_AT = 280; // u8[16]

const scriptValue = (script: string, key: string) =>
  new RegExp(`^\\s*${key}\\s*=\\s*([^;]*);`, "im").exec(script)?.[1]?.trim() ?? "";

export function demoIdentity(
  bytes: Uint8Array,
  fileName: string,
  sha256: string,
): Required<ReplayIdentity> {
  if (cString(bytes.subarray(0, 16)) !== MAGIC) throw new Error(`${fileName}: not a demo file`);
  const script = startScript(bytes);
  return {
    id: Buffer.from(bytes.subarray(GAME_ID_AT, GAME_ID_AT + 16)).toString("hex"),
    fileName,
    sha256,
    engineVersion: engineVersion(bytes),
    gameVersion: scriptValue(script, "gametype"),
    map: scriptValue(script, "mapname"),
  };
}

export function replayIdentity(path: string): Required<ReplayIdentity> {
  const file = readFileSync(path);
  const sha256 = sha256Hex(file);
  return demoIdentity(gunzipSync(file), basename(path), sha256);
}
