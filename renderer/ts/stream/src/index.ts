// Recorded render streams, as the pages use them: a player whose decoder runs in a
// worker fills a render interface block in an ordinary ArrayBuffer from a recording.
// Tools and tests import the modules themselves.

export { collect } from "./fetch/body.ts";
export type { BufferState, BufferStatus } from "./fetch/buffer-status.ts";
export { FetchSource } from "./fetch/fetch-source.ts";
export { transferOfEntry } from "./fetch/network.ts";
export { COMPUTER_BUDGET_BYTES, PHONE_BUDGET_BYTES } from "./fetch/playback-buffer.ts";
export { serveFetches } from "./fetch/port-fetch.ts";
export type { Manifest } from "./format/manifest.ts";
export { isNewerFormat, isOlderFormat } from "./format7/index-file.ts";
export type { PlayerStats, PlayerStatus, StreamPlayer } from "./player/stream-player.ts";
export { decodedAheadBudget } from "./worker/decoded-ahead.ts";
export { openInWorker } from "./worker/open.ts";
export type { OpenOptions } from "./worker/protocol.ts";
