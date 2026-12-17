// The two header fields of a demo file the published folder shows: when the game
// was played (unix time, seconds) and how long it ran. Offsets as in identity.ts.
import { gunzipSync } from "node:zlib";

const UNIX_TIME_AT = 296; // u64
const GAME_TIME_AT = 312; // i32, seconds

export interface DemoTimes {
  unixTime: number;
  gameSeconds: number;
}

export function demoTimes(demo: Uint8Array): DemoTimes {
  const view = new DataView(demo.buffer, demo.byteOffset, demo.byteLength);
  return {
    unixTime: Number(view.getBigUint64(UNIX_TIME_AT, true)),
    gameSeconds: view.getInt32(GAME_TIME_AT, true),
  };
}

export function replayTimes(file: Uint8Array): DemoTimes {
  return demoTimes(gunzipSync(file));
}

/** A date as `2026-11-26T21:55:07Z`. */
export function isoDate(unixSeconds: number): string {
  return `${new Date(unixSeconds * 1000).toISOString().slice(0, 19)}Z`;
}
