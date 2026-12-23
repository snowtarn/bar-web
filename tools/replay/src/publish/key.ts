// What a published version of a replay is a function of (docs/recorded-stream.md,
// "The published folder"): the replay (its id fixes its engine and game version),
// the stored format's version, the render interface's version, the encoding
// options, the layout of the published folder, the side files' version
// (side-files.ts) and the recording's version (recording.ts: the exporter, the recorder
// and the encoder). The key's folder is named by the format and interface versions,
// the tier of the recording at its root and a hash of the rest; the publish manifest
// holds all of it in plain text.
import { LAYOUT_VERSION as INTERFACE_VERSION } from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { FORMAT_VERSION } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { INDEX_VERSION } from "../../../../renderer/ts/stream/src/format7/index-file.ts";
import { sha256Hex } from "../common/hash.ts";
import { CHUNK_SECONDS_7, DEFAULTS } from "../encode/defaults.ts";
import type { ReplayIdentity } from "../encode/write.ts";
import { RECORDING_7_VERSION, RECORDING_VERSION } from "./recording.ts";
import { SIDE_FILES_VERSION } from "./side-files.ts";

/** The published folder's layout version: change it when this tool arranges files differently. */
export const LAYOUT_VERSION = 1;

export const TIERS = ["full", "thin"];

/** The formats a replay can be published in; the first unless asked otherwise. */
export const FORMATS = [INDEX_VERSION, FORMAT_VERSION] as const;
export type StoredFormat = (typeof FORMATS)[number];

export interface EncodingOptions {
  chunkSeconds: number;
  compressor: string;
  tracks: string[];
  tiers: string[];
}

export interface PublishKey {
  replay: string;
  engineVersion: string;
  gameVersion: string;
  formatVersion: number;
  interfaceVersion: number;
  options: EncodingOptions;
  layoutVersion: number;
  sideFilesVersion: number;
  recordingVersion: number;
}

/** The options a format 6 recording is encoded with; another compressor for a draft (--draft). */
export function defaultOptions(compressor = DEFAULTS.compressor): EncodingOptions {
  return {
    chunkSeconds: DEFAULTS.chunkSeconds,
    compressor,
    tracks: [...DEFAULTS.tracks],
    tiers: [...TIERS],
  };
}

/** Those of a format 7 recording: one for every device. */
export function options7(compressor = DEFAULTS.compressor): EncodingOptions {
  return { ...defaultOptions(compressor), chunkSeconds: CHUNK_SECONDS_7, tiers: ["full"] };
}

/** @param format the stored format, which goes with the options */
export function currentKey(
  replay: ReplayIdentity,
  options: EncodingOptions = defaultOptions(),
  format: StoredFormat = FORMAT_VERSION,
): PublishKey {
  return {
    replay: replay.id,
    engineVersion: replay.engineVersion,
    gameVersion: replay.gameVersion,
    formatVersion: format,
    interfaceVersion: INTERFACE_VERSION,
    options,
    layoutVersion: LAYOUT_VERSION,
    sideFilesVersion: SIDE_FILES_VERSION,
    recordingVersion: format === INDEX_VERSION ? RECORDING_7_VERSION : RECORDING_VERSION,
  };
}

/** The key of a replay published in `format` with the default options, or another compressor. */
export function keyFor(
  replay: ReplayIdentity,
  format: StoredFormat = FORMATS[0],
  compressor?: string,
): PublishKey {
  const options = format === INDEX_VERSION ? options7(compressor) : defaultOptions(compressor);
  return currentKey(replay, options, format);
}

/** A hash of the options, the layout version, the side files' and the recording's versions. */
export function optionsHash(key: PublishKey): string {
  const text = JSON.stringify([
    key.options,
    key.layoutVersion,
    key.sideFilesVersion,
    key.recordingVersion,
  ]);
  return sha256Hex(text).slice(0, 8);
}

/** The key's folder name: `i<interface>-f<format>-full-<options hash>`. */
export function keyName(key: PublishKey): string {
  return `i${key.interfaceVersion}-f${key.formatVersion}-full-${optionsHash(key)}`;
}

/** The key's folder under the out root (docs/pipeline.md, "The published layout"). */
export function keyPath(key: PublishKey): string {
  return `recordings/${key.replay}/${key.engineVersion}/${keyName(key)}`;
}
