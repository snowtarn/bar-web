// Two recordings of the same replay differ in one place only: the players table,
// which holds the players' CPU usage and ping (wall-clock dependent) and is
// rewritten, with a new sequence number, whenever they change (in two engine runs
// of the 1v1, 210 of 11,956 frame records differ, every one in this table). A
// recording has no use for the CPU usage of the machine that made it, so this
// filter makes the table a function of the replay alone: the usage is zeroed, a
// write that then changes nothing is dropped, and the sequence of the writes left
// is renumbered 2, 4, 6, ... (even: not mid-write, as a reader's sequence lock
// reads it). `writeRecording` applies it with `stablePlayers`.
import { HeaderField, TableWord } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import { sameBytes } from "../common/bytes.ts";
import type { Patch, RawFrame } from "./raw.ts";

// Words of a player record that depend on the machine (PlayerRecord in renderer/ts/scene/src/reader/layout.ts).
const CPU_USAGE_AT = 12;
const PING_AT = 16;
const HEADER_AT = 0;
const FIRST_RECORD_AT = 16;

export class PlayerStabiliser {
  private playersAt = 0;
  private last: Uint8Array | null = null;
  private writes = 0;

  /** The frame with its players-table patch made stable (or removed); other patches as they are. */
  apply(raw: RawFrame): RawFrame {
    this.findTable(raw.patches);
    if (this.playersAt === 0) return raw;
    const patches: Patch[] = [];
    for (const p of raw.patches) {
      const stable = p.offset === this.playersAt ? this.stable(p) : p;
      if (stable) patches.push(stable);
    }
    return { ...raw, patches };
  }

  // The table's place is a word of the block's header, written by the first frame.
  private findTable(patches: Patch[]) {
    if (this.playersAt !== 0) return;
    const header = patches.find((p) => p.offset === HEADER_AT);
    if (!header) return;
    this.playersAt = new DataView(header.bytes.buffer, header.bytes.byteOffset).getUint32(
      HeaderField.playersOffset,
      true,
    );
  }

  private stable(patch: Patch): Patch | null {
    const bytes = patch.bytes.slice();
    const view = new DataView(bytes.buffer);
    const recordBytes = view.getUint32(TableWord.recordBytes * 4, true);
    for (let at = FIRST_RECORD_AT; at + recordBytes <= bytes.length; at += recordBytes) {
      view.setFloat32(at + CPU_USAGE_AT, 0, true);
      view.setUint32(at + PING_AT, 0, true);
    }
    const content = bytes.subarray(TableWord.sequence * 4 + 4);
    if (this.last && sameBytes(content, this.last)) return null;
    this.last = content.slice();
    view.setUint32(TableWord.sequence * 4, 2 * ++this.writes, true);
    return { offset: patch.offset, bytes };
  }
}
