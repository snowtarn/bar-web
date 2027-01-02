// The identity (identity.ts) of a replay file on this disk.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { gunzipSync } from "node:zlib";
import { sha256Hex } from "../common/hash.ts";
import { demoIdentity, type ReplayIdentity } from "./identity.ts";

export function replayIdentity(path: string): Required<ReplayIdentity> {
  const file = readFileSync(path);
  const sha256 = sha256Hex(file);
  return demoIdentity(gunzipSync(file), basename(path), sha256);
}
