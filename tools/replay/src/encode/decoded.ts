// An encoded recording read for its asset list (assets.ts) as its raw file is (recording.ts): decoded
// as a player decodes it. For a recording that came without its raw file.
import { BlockWriter } from "../../../../renderer/ts/stream/src/block/block-writer.ts";
import { StreamDecoder } from "../../../../renderer/ts/stream/src/decode/decoder.ts";
import { unpackFrame } from "../../../../renderer/ts/stream/src/decode/frame-packet.ts";
import type { Source } from "../../../../renderer/ts/stream/src/fetch/source.ts";
import type {
  DefNames,
  DetailsFrame,
} from "../../../../renderer/ts/stream/src/tracks/details-track.ts";
import type { UsedFrame, UsedRecording } from "./assets.ts";
import { tableBytesAt } from "./block-tables.ts";
import { initialFeatures } from "./recording.ts";

const startOf = ({ u8: block, u32: words, layout }: BlockWriter) => ({
  replay: {
    block,
    tableBytes: (table: number) => tableBytesAt(block, layout.tables[table] as number),
  },
  features: initialFeatures({ layout, words }),
});

export class DecodedRecording implements UsedRecording {
  start: UsedRecording["start"] = null;
  private readonly names = new Map<number, DefNames>();
  private readonly source: Source;

  constructor(source: Source) {
    this.source = source;
  }

  get defNames(): DefNames[] {
    return [...this.names.values()];
  }

  private note(details: DetailsFrame | undefined) {
    for (const name of details?.names ?? []) this.names.set(name.def, name);
  }

  /** Every frame in order (`start` is set before the first). A frame is good until the next one. */
  async *frames(): AsyncGenerator<UsedFrame> {
    const decoder = await StreamDecoder.open(this.source);
    const { base, blockBytes, manifest } = decoder.opened();
    const writer = new BlockWriter(base, blockBytes);
    await decoder.addTrack("sound", manifest.frames.first);
    const details = await decoder.addTrack<DetailsFrame>("details", manifest.frames.first);
    this.note(details?.start);
    for (let f = await decoder.next(); f; f = await decoder.next()) {
      this.note(f.details);
      const { frame, tables } = unpackFrame(f.packet);
      writer.applyTables(tables);
      writer.publish(frame);
      this.start ??= startOf(writer);
      yield frame;
      decoder.pool.give(f.packet);
    }
  }
}
