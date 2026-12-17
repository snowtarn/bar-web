// The texture names a recording's block holds before its first frame: the map
// file and the ground record's textures; from a published recording (its header
// file's base patches) or from a raw recording (its first frame, read as soon as
// it is written).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { InterfaceReader } from "../../../../renderer/ts/scene/src/reader/interface-reader.ts";
import { decodeHeader } from "../../../../renderer/ts/stream/src/format/header.ts";
import { Recording } from "../encode/recording.ts";
import type { Names } from "./kinds.ts";

function unpack(file: string, bytes: Uint8Array): Uint8Array {
  if (file.endsWith(".br")) return brotliDecompressSync(bytes);
  if (file.endsWith(".gz")) return gunzipSync(bytes);
  return bytes;
}

/** The names in the block a recording's header builds (manifest.json's header file). */
export function recordingNames(recording: string): Names {
  const manifest = JSON.parse(readFileSync(join(recording, "manifest.json"), "utf8"));
  const file = manifest.header.file as string;
  const header = decodeHeader(unpack(file, readFileSync(join(recording, file))));
  const block = new Uint8Array(header.blockBytes);
  for (const patch of header.base) block.set(patch.bytes, patch.offset);
  return blockNames(block);
}

/** The names in a raw recording's block at its first frame (waiting for it while it is recorded). */
export async function rawNames(raw: string): Promise<Names> {
  const recording = new Recording();
  for await (const _ of recording.frames(raw, true)) break;
  if (!recording.start) throw new Error(`${raw}: no frames`);
  return blockNames(recording.start.replay.block);
}

/** The names in a block. */
export function blockNames(block: Uint8Array): Names {
  const reader = new InterfaceReader(block.buffer as ArrayBuffer, block.byteOffset);
  const ground = reader.ground();
  return {
    mapFile: reader.mapInfo().fileName,
    splatDistrTex: ground?.splatDistrTex ?? "",
    splatDetailNormalTex: ground?.splatDetailNormalTex ?? [],
    blendNormalsTex: ground?.blendNormalsTex ?? "",
    specularTex: ground?.specularTex ?? "",
  };
}
