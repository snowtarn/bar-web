// A raw recording read frame by frame, with what a stream's header needs: the
// block's static parts, the tables at the start and every later change of a
// table record, the features at the start, the unit definitions' names.
import {
  ONCE_FIELDS,
  TableWord,
  TERRAIN_LOG_HEADER_BYTES,
  TerrainLogWord,
} from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import { AdditionsRemover } from "./additions.ts";
import { type Patch, type RawFrame, type RawHeader, rawFileStream, readRaw } from "./raw.ts";
import { BlockReplay, type Frame } from "./replay.ts";
import { PlayerStabiliser } from "./stable-players.ts";

export interface TableChange {
  frame: number;
  table: number; // index in TABLE_FIELDS
  record: number;
  bytes: Uint8Array;
}

export interface Start {
  header: RawHeader;
  base: Patch[]; // the block's static parts, as after the first frame
  replay: BlockReplay; // the block after the first frame
  tables: Uint8Array[]; // as after the first frame
  features: Map<number, Uint32Array>; // feature slots ever written, as after the first frame
}

// The words per record of each kind, from the block.
export function recordWords(replay: BlockReplay) {
  const l = replay.layout;
  return {
    unit: l.unitRecordBytes / 4,
    piece: l.pool.recordBytes / 4,
    projectile: l.projectileSlots.recordBytes / 4,
    event: l.eventRecords.recordBytes / 4,
    feature: l.featureSlots.recordBytes / 4,
  };
}

export function initialFeatures(
  replay: Pick<BlockReplay, "layout" | "words">,
): Map<number, Uint32Array> {
  const { offset, recordBytes, capacity } = replay.layout.featureSlots;
  const out = new Map<number, Uint32Array>();
  for (let slot = 0; slot < capacity; slot++) {
    const at = (offset + slot * recordBytes) / 4;
    if (replay.words[at] === 0) continue; // never written
    out.set(slot, replay.words.slice(at, at + recordBytes / 4));
  }
  return out;
}

// The patches of the first frame that are not the frame's own: the header,
// the regions written once (map, light, heights, ground, the view's status),
// the tables, the feature table, and the headers of the projectile table, the
// event ring and the terrain log with their counters at 0 (the log's frame -1).
export function basePatches(first: RawFrame, replay: BlockReplay): Patch[] {
  const l = replay.layout;
  const words = replay.words;
  const header = (field: number) => words[field / 4] as number;
  const keep = new Set([
    0,
    ...ONCE_FIELDS.map(header).filter((offset) => offset !== 0),
    ...l.tables.filter((offset) => offset !== 0),
    l.features,
  ]);
  const out: Patch[] = [];
  for (const p of first.patches) {
    if (keep.has(p.offset) && !(p.offset === l.features && p.bytes.length === 32))
      out.push({ offset: p.offset, bytes: p.bytes.slice() });
    if (p.offset === l.projectiles || p.offset === l.events) {
      const bytes = p.bytes.slice();
      const counters = p.offset === l.events ? [0, 1, 5] : [0, 4, 5];
      for (const w of counters) new DataView(bytes.buffer).setUint32(w * 4, 0, true);
      out.push({ offset: p.offset, bytes });
    }
    if (p.offset === l.terrain && p.bytes.length === TERRAIN_LOG_HEADER_BYTES)
      out.push({ offset: p.offset, bytes: emptyTerrainLog(p.bytes) });
  }
  return out;
}

// A terrain log's header as before anything was logged.
function emptyTerrainLog(header: Uint8Array): Uint8Array {
  const bytes = header.slice();
  const view = new DataView(bytes.buffer);
  for (const w of [TerrainLogWord.sequence, TerrainLogWord.written]) view.setUint32(w * 4, 0, true);
  view.setInt32(TerrainLogWord.frame * 4, -1, true);
  return bytes;
}

// Records of a table that differ between two copies of it.
export function changedRecords(before: Uint8Array, after: Uint8Array): number[] {
  const view = new DataView(after.buffer, after.byteOffset);
  const recordsOffset = view.getUint32(TableWord.recordsOffset * 4, true);
  const recordBytes = view.getUint32(TableWord.recordBytes * 4, true);
  const count = view.getUint32(TableWord.count * 4, true);
  const out: number[] = [];
  for (let r = 0; r < count; r++) {
    const at = recordsOffset + r * recordBytes;
    for (let b = 0; b < recordBytes; b++)
      if (before[at + b] !== after[at + b]) {
        out.push(r);
        break;
      }
  }
  return out;
}

export class Recording {
  start: Start | null = null;
  private readonly stabiliser: PlayerStabiliser | null;
  private readonly additions: boolean;
  private remover: AdditionsRemover | null = null;
  readonly tableChanges: TableChange[] = [];
  readonly defNames: { def: number; bytes: Uint8Array }[] = [];
  private tables: Uint8Array[] = [];

  // `stablePlayers`: the players table without the watching client's CPU usage (stable-players.ts).
  // `additions`: with what the block says beyond format 6 (additions.ts).
  constructor(stablePlayers = false, additions = true) {
    this.stabiliser = stablePlayers ? new PlayerStabiliser() : null;
    this.additions = additions;
  }

  private header: RawHeader | null = null;
  private replay: BlockReplay | null = null;

  // Every frame of the file, in order (`start` is set before the first); `follow`: the
  // file is still being recorded (raw.ts rawFileStream).
  async *frames(path: string, follow = false): AsyncGenerator<Frame> {
    for await (const item of readRaw(rawFileStream(path, follow))) {
      const frame = this.add(item);
      if (frame) yield frame;
    }
  }

  // The next item of a raw file, the header first: the frame it makes (null for the header).
  add(item: RawHeader | RawFrame): Frame | null {
    if (!("patches" in item)) {
      this.header = item;
      this.replay = new BlockReplay(item.blockBytes);
      if (!this.additions && item.additions > 0) this.remover = new AdditionsRemover();
      return null;
    }
    const { header, replay } = this;
    if (!replay || !header) throw new Error("frame before the header");
    const plain = this.remover ? this.remover.apply(item) : item;
    const frame = replay.apply(this.stabiliser ? this.stabiliser.apply(plain) : plain);
    this.defNames.push(...frame.defNames);
    if (this.start === null) {
      this.tables = replay.layout.tables.map((offset, t) =>
        offset === 0 ? new Uint8Array(0) : replay.tableBytes(t),
      );
      this.start = {
        header,
        base: basePatches(item, replay),
        replay,
        tables: this.tables.slice(),
        features: initialFeatures(replay),
      };
    } else {
      this.noteTables(frame, replay);
    }
    return frame;
  }

  private noteTables(frame: Frame, replay: BlockReplay): void {
    for (const write of frame.tables) {
      const before = this.tables[write.table] as Uint8Array;
      const after = replay.tableBytes(write.table);
      const view = new DataView(after.buffer);
      const recordsOffset = view.getUint32(TableWord.recordsOffset * 4, true);
      const recordBytes = view.getUint32(TableWord.recordBytes * 4, true);
      for (const record of changedRecords(before, after)) {
        const at = recordsOffset + record * recordBytes;
        this.tableChanges.push({
          frame: frame.frame,
          table: write.table,
          record,
          bytes: after.slice(at, at + recordBytes),
        });
      }
      this.tables[write.table] = after;
    }
  }
}
