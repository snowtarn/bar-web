// Replays a raw recording's patches into a block the size of the engine's and
// turns each frame's patches into what changed, by kind: the frame's unit
// records, the units whose pieces were written, projectile and feature slots
// written, the new events, the tables and regions rewritten; and its track
// entries into the view's and the details' changes.
import {
  EventHeaderWord,
  type Layout,
  layoutOf,
  PIECE_ENTRY_BYTES,
  SLOT_HEADER_BYTES,
  SlotWord,
  TABLE_HEADER_BYTES,
  TableWord,
  TERRAIN_CHANGE_BYTES,
  TerrainLogWord,
} from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import type { RegionWrite } from "../../../../renderer/ts/stream/src/format/chunk.ts";
import type { DefNames } from "../../../../renderer/ts/stream/src/format/header.ts";
import { wordsOf } from "../../../../renderer/ts/stream/src/format/words.ts";
import type { DetailsFrame } from "../../../../renderer/ts/stream/src/tracks/details-track.ts";
import type { TerrainPatch } from "../../../../renderer/ts/stream/src/tracks/terrain-track.ts";
import type {
  ViewFrame,
  ViewTeamChange,
} from "../../../../renderer/ts/stream/src/tracks/view-track.ts";
import { type RawFrame, type TrackEntry, TrackKind } from "./raw.ts";

export interface UnitPieces {
  id: number;
  records: Uint32Array; // pieceCount records
}

export interface PieceWrite extends UnitPieces {
  entry: Uint32Array; // the directory entry's 4 words
}

export interface SlotWrite {
  slot: number;
  words: Uint32Array;
}

export interface TableWrite {
  table: number; // index in TABLE_FIELDS
  bytes: Uint8Array;
}

/** What happens in a frame of the game, without how the block holds it. */
export interface GameFrame {
  frame: number;
  unitCount: number;
  units: Uint32Array; // unitCount records, unitRecordBytes / 4 words each
  pieces: UnitPieces[];
  projectiles: SlotWrite[];
  events: Uint32Array; // the new events, in order
  features: SlotWrite[];
  regions: RegionWrite[];
  view: ViewFrame;
  details: DetailsFrame;
  terrain: TerrainPatch[]; // the heightmap's rectangles rewritten, as logged
  defNames: DefNames[];
}

export interface Frame extends GameFrame {
  slotHeader: Uint32Array;
  pieces: PieceWrite[];
  projectileHeader: Uint32Array;
  eventHeader: Uint32Array;
  featureHeader: Uint32Array | null; // when the table's header was written
  tables: TableWrite[];
}

const FLAG_DESTROYED = 2 << 24; // unit record word 1

// A frame's track entries as the view's changes (by ally team) and the details'.
export function tracksOf(frame: number, tracks: TrackEntry[]) {
  const teams = new Map<number, ViewTeamChange>();
  const team = (allyTeam: number) => {
    let change = teams.get(allyTeam);
    if (!change) {
      change = { allyTeam, flags: null, grid: null, radar: null };
      teams.set(allyTeam, change);
    }
    return change;
  };
  const details: DetailsFrame = { frame, units: [], gone: [] };
  const defNames: { def: number; bytes: Uint8Array }[] = [];
  for (const t of tracks) {
    if (t.kind === TrackKind.viewFlags) team(t.key).flags = wordsOf(t.bytes);
    else if (t.kind === TrackKind.viewGrid) team(t.key).grid = t.bytes.slice();
    else if (t.kind === TrackKind.viewRadar) team(t.key).radar = wordsOf(t.bytes);
    else if (t.kind === TrackKind.details)
      details.units.push({ id: t.key, bytes: t.bytes.slice() });
    else if (t.kind === TrackKind.defNames) defNames.push({ def: t.key, bytes: t.bytes.slice() });
  }
  const view: ViewFrame = {
    frame,
    teams: [...teams.values()].sort((a, b) => a.allyTeam - b.allyTeam),
  };
  return { view, details, defNames };
}

export class BlockReplay {
  readonly block: Uint8Array;
  readonly words: Uint32Array;
  private layoutCache: Layout | null = null;
  private eventsRead = 0;
  private terrainRead = -1; // the terrain log's written as last read (-1: before the first frame)

  constructor(blockBytes: number) {
    this.block = new Uint8Array(blockBytes);
    this.words = new Uint32Array(this.block.buffer);
  }

  get layout(): Layout {
    if (!this.layoutCache) throw new Error("no frame applied yet");
    return this.layoutCache;
  }

  apply(raw: RawFrame): Frame {
    for (const patch of raw.patches) this.block.set(patch.bytes, patch.offset);
    this.layoutCache ??= layoutOf(this.block);
    const frame = this.emptyFrame(raw);
    for (const patch of raw.patches) this.classify(patch.offset, patch.bytes.length, frame);
    this.readEvents(frame);
    this.readTerrain(frame);
    const w = this.layout.unitRecordBytes / 4;
    for (let r = 0; r < frame.unitCount; r++)
      if (((frame.units[r * w + 1] as number) & FLAG_DESTROYED) !== 0)
        frame.details.gone.push(frame.units[r * w] as number);
    return frame;
  }

  private emptyFrame(raw: RawFrame): Frame {
    const l = this.layout;
    const published = this.word(44);
    const slot = l.slotOffset + ((published - 1) % l.slotCount) * l.slotBytes;
    const slotHeader = this.slice(slot, SLOT_HEADER_BYTES);
    const unitCount = slotHeader[SlotWord.unitCount] as number;
    const records = slot + (slotHeader[SlotWord.recordsOffset] as number);
    return {
      frame: raw.frame,
      slotHeader,
      unitCount,
      units: this.slice(records, unitCount * l.unitRecordBytes),
      pieces: [],
      projectileHeader: this.slice(l.projectiles, TABLE_HEADER_BYTES),
      projectiles: [],
      eventHeader: this.slice(l.events, TABLE_HEADER_BYTES),
      events: new Uint32Array(0),
      featureHeader: null,
      features: [],
      tables: [],
      regions: [],
      terrain: [],
      ...tracksOf(raw.frame, raw.tracks),
    };
  }

  private classify(offset: number, length: number, frame: Frame): void {
    const l = this.layout;
    const inside = (start: number, bytes: number) => offset >= start && offset < start + bytes;
    const table = offset === 0 ? -1 : l.tables.indexOf(offset);
    const region = offset === 0 ? -1 : l.regions.indexOf(offset);
    if (table >= 0) {
      frame.tables.push({ table, bytes: this.block.slice(offset, offset + length) });
    } else if (region >= 0) {
      frame.regions.push({ region, words: this.slice(offset, length) });
    } else if (inside(l.directory, l.maxUnits * PIECE_ENTRY_BYTES)) {
      const id = (offset - l.directory) / PIECE_ENTRY_BYTES;
      const entry = this.slice(offset, PIECE_ENTRY_BYTES);
      const count = (entry[3] as number) & 0xffff;
      const first = l.pool.offset + (entry[2] as number) * l.pool.recordBytes;
      frame.pieces.push({ id, entry, records: this.slice(first, count * l.pool.recordBytes) });
    } else if (
      inside(l.projectileSlots.offset, l.projectileSlots.capacity * l.projectileSlots.recordBytes)
    ) {
      frame.projectiles.push(
        this.slotWrite(l.projectileSlots.offset, l.projectileSlots.recordBytes, offset),
      );
    } else if (
      inside(l.featureSlots.offset, l.featureSlots.capacity * l.featureSlots.recordBytes)
    ) {
      frame.features.push(
        this.slotWrite(l.featureSlots.offset, l.featureSlots.recordBytes, offset),
      );
    } else if (offset === l.features && length === TABLE_HEADER_BYTES) {
      frame.featureHeader = this.slice(l.features, TABLE_HEADER_BYTES);
    }
  }

  private slotWrite(start: number, recordBytes: number, offset: number): SlotWrite {
    return { slot: (offset - start) / recordBytes, words: this.slice(offset, recordBytes) };
  }

  private readEvents(frame: Frame): void {
    const l = this.layout;
    const written = frame.eventHeader[EventHeaderWord.written] as number;
    const { capacity, recordBytes, offset } = l.eventRecords;
    const count = Math.min(written - this.eventsRead, capacity);
    const words = recordBytes / 4;
    const events = new Uint32Array(count * words);
    for (let k = 0; k < count; k++) {
      const n = written - count + k;
      const at = (offset + (n % capacity) * recordBytes) / 4;
      events.set(this.words.subarray(at, at + words), k * words);
    }
    frame.events = events;
    this.eventsRead = written;
  }

  // The rectangles logged since the last frame, with their heights as the block
  // holds them now (the whole heightmap if the log lost some). The first
  // frame's are in the heightmap the stream's header holds.
  private readTerrain(frame: Frame): void {
    const log = this.layout.terrain / 4;
    const written = this.words[log + TerrainLogWord.written] as number;
    const read = this.terrainRead;
    this.terrainRead = written;
    if (read < 0 || written === read) return;
    const { width, height } = this.layout.heightmap;
    const capacity = this.words[log + TerrainLogWord.capacity] as number;
    if (written - read > capacity) {
      frame.terrain.push(this.terrainPatch({ x1: 0, z1: 0, x2: width - 1, z2: height - 1 }));
      return;
    }
    const records = log + (this.words[log + TerrainLogWord.recordsOffset] as number) / 4;
    for (let n = read; n !== written; n = (n + 1) >>> 0) {
      const at = records + (n % capacity) * (TERRAIN_CHANGE_BYTES / 4);
      const first = this.words[at + 1] as number;
      const last = this.words[at + 2] as number;
      const rect = { x1: first & 0xffff, z1: first >>> 16, x2: last & 0xffff, z2: last >>> 16 };
      frame.terrain.push(this.terrainPatch(rect));
    }
  }

  private terrainPatch(r: Omit<TerrainPatch, "heights">): TerrainPatch {
    const { offset, width } = this.layout.heightmap;
    const across = r.x2 - r.x1 + 1;
    const heights = new Uint32Array(across * (r.z2 - r.z1 + 1));
    for (let z = r.z1; z <= r.z2; z++) {
      const at = offset / 4 + z * width + r.x1;
      heights.set(this.words.subarray(at, at + across), (z - r.z1) * across);
    }
    return { ...r, heights };
  }

  private word(offset: number): number {
    return this.words[offset / 4] as number;
  }

  private slice(offset: number, bytes: number): Uint32Array {
    return this.words.slice(offset / 4, (offset + bytes) / 4);
  }

  // The table's bytes as they are now.
  tableBytes(table: number): Uint8Array {
    const at = this.layout.tables[table] as number;
    const w = this.words.subarray(at / 4, at / 4 + 4);
    const bytes =
      (w[TableWord.recordsOffset] as number) +
      (w[TableWord.count] as number) * (w[TableWord.recordBytes] as number);
    return this.block.slice(at, at + bytes);
  }
}
