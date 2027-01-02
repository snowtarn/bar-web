// Where gather.ts gets each frame's block: the recording's stream decoded as a
// player decodes it, or the raw recording replayed (also while it is recorded).
import { BlockWriter } from "../../../../renderer/ts/stream/src/block/block-writer.ts";
import { StreamDecoder } from "../../../../renderer/ts/stream/src/decode/decoder.ts";
import { unpackFrame } from "../../../../renderer/ts/stream/src/decode/frame-packet.ts";
import { FileSource } from "../encode/file-source.ts";
import { rawFileStream } from "../encode/raw-file.ts";
import { Recording } from "../encode/recording.ts";
import type { BlockFrame } from "./gather.ts";

/** The frames of a recording's directory, decoded. */
export async function* streamFrames(dir: string): AsyncGenerator<BlockFrame> {
  const decoder = await StreamDecoder.open(new FileSource(dir));
  const opened = decoder.opened();
  const writer = new BlockWriter(opened.base, opened.blockBytes);
  for (;;) {
    const f = await decoder.next();
    if (!f) return;
    const { frame: state, tables } = unpackFrame(f.packet);
    if (tables.length > 0) writer.applyTables(tables);
    writer.publish(state);
    decoder.pool.give(f.packet);
    yield { frame: f.frame, block: writer.buffer };
  }
}

/** The frames of a raw recording (`follow`: still being recorded), the players table stable. */
export async function* rawFrames(path: string, follow = false): AsyncGenerator<BlockFrame> {
  const recording = new Recording(true);
  for await (const f of recording.frames(rawFileStream(path, follow))) {
    const block = recording.start?.replay.block.buffer as ArrayBuffer;
    yield { frame: f.frame, block };
  }
}
