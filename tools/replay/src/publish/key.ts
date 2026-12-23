// What a published version of a replay is a function of (docs/recorded-stream.md,
// "The published folder"): the replay (its id fixes its engine and game version),
// the stored format's version, the render interface's version, the encoding
// options, the layout of the published folder, the side files' version
// (side-files.ts) and the recording's version (recording.ts: the exporter, the recorder
// and the encoder). The key's folder is named by the format and interface versions,
// "full" (there was a smaller tier once) and a hash of the rest; the publish manifest
// holds all of it in plain text.
import { LAYOUT_VERSION as INTERFACE_VERSION } from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { INDEX_VERSION as FORMAT_VERSION } from "../../../../renderer/ts/stream/src/format7/index-file.ts";
import { sha256Hex } from "../common/hash.ts";
import { CHUNK_SECONDS, COMPRESSOR } from "../encode/defaults.ts";
import type { ReplayIdentity } from "../encode/identity.ts";
import { RECORDING_VERSION } from "./recording.ts";
import { SIDE_FILES_VERSION } from "./side-files.ts";

/** The published folder's layout version: change it when this tool arranges files differently. */
export const LAYOUT_VERSION = 1;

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

/** The options a recording is encoded with; another compressor for a draft (--draft). `tracks`
 * and `tiers` are the same for all: the keys of what is published hold them. */
export function encodingOptions(compressor = COMPRESSOR): EncodingOptions {
  return {
    chunkSeconds: CHUNK_SECONDS,
    compressor,
    tracks: ["view", "details", "sound"],
    tiers: ["full"],
  };
}

/** The key of a replay published with the default compressor, or another one. */
export function keyFor(replay: ReplayIdentity, compressor?: string): PublishKey {
  return {
    replay: replay.id,
    engineVersion: replay.engineVersion,
    gameVersion: replay.gameVersion,
    formatVersion: FORMAT_VERSION,
    interfaceVersion: INTERFACE_VERSION,
    options: encodingOptions(compressor),
    layoutVersion: LAYOUT_VERSION,
    sideFilesVersion: SIDE_FILES_VERSION,
    recordingVersion: RECORDING_VERSION,
  };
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
