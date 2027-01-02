// A raw recording of a few frames in which nothing happens, made of the block that the renderer's
// tests draw: enough for the encoder to run, without an engine.
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { LAYOUT_VERSION } from "../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { RAW_MAGIC, RAW_VERSION } from "../../../tools/replay/src/encode/raw.ts";

const BLOCK = new URL("../../fixtures/conformance/cbb8.block.gz", import.meta.url);

const words = (...values: number[]) => Buffer.from(Uint32Array.from(values).buffer);

// A frame's record: its length, number, count of patches and of track entries, then the patches.
function record(frame: number, patches: Buffer[] = []): Buffer {
  const body = Buffer.concat(patches);
  return Buffer.concat([words(16 + body.length, frame, patches.length, 0), body]);
}

const wholeBlock = (block: Buffer) => Buffer.concat([words(0, block.length), block]);

export function smallRecording(frames: number): Buffer {
  const block = gunzipSync(readFileSync(BLOCK));
  const header = words(RAW_MAGIC, RAW_VERSION, LAYOUT_VERSION, block.length, 0, 0, 0, 0);
  const rest = Array.from({ length: frames - 1 }, (_, i) => record(i + 1));
  return gzipSync(Buffer.concat([header, record(0, [wholeBlock(block)]), ...rest]));
}
