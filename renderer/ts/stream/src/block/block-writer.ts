// Writes a recording's frames into a render interface block in an ordinary
// ArrayBuffer, the way the engine side would publish them, so that the
// renderer's own reader (InterfaceReader) reads it unchanged: the frame into the
// slot readers are not directed to, pieces into the pool under each unit's
// sequence, projectile and feature slots in place under theirs, events into the
// ring, regions (builders, team states, players) as the engine wrote them.
// Sequences are the writer's own; only their changes matter to a reader.
//
// The page's player owns the one block (the worker that decodes holds none):
// the writer is the adapter from the stored format's frames to the block.

import {
  EventRecord,
  EventType,
  FeatureEventFlags,
  FeatureFlags,
  FeatureRecord,
  ProjectileFlags,
  ProjectileRecord,
} from "../../../scene/dist/interface.js";
import type { PieceUpdate, RegionWrite, SlotWrite, StreamFrame } from "../format/frame.ts";
import {
  EVENT_EPOCH_WORD,
  EventHeaderWord,
  FeatureHeaderWord,
  HeaderField,
  type Layout,
  layoutOf,
  PIECE_ENTRY_BYTES,
  ProjectileHeaderWord,
  SLOT_HEADER_BYTES,
  SlotWord,
  TableWord,
} from "./block-layout.ts";

export interface Patch {
  offset: number;
  bytes: Uint8Array;
}

export interface TableChange {
  frame: number;
  table: number;
  record: number;
  bytes: Uint8Array;
}

const COPY_BY_VIEW = 64; // words: a longer range is copied through a view

const word = (byteOffset: number) => byteOffset / 4;
const shift = (byteOffset: number) => 8 * (byteOffset % 4);

const PROJECTILE_WORDS = word(ProjectileRecord.bytes);
const PROJECTILE_FLAGS = word(ProjectileRecord.flags);
// A feature record's word with its definition, team and flags.
const FEATURE_DEF_TEAM_FLAGS = word(FeatureRecord.featureDefId);
// An event record's words, and where its small fields are in them.
const EVENT_TYPE_WORD = word(EventRecord.type);
const EVENT_UNIT_WORD = word(EventRecord.unitId);
const EVENT_TEAM_WORD = word(EventRecord.team);

export class BlockWriter {
  readonly buffer: ArrayBuffer;
  readonly u8: Uint8Array;
  readonly u32: Uint32Array;
  readonly layout: Layout;
  private readonly base: Patch[]; // the tables and the feature table as at the start (for a seek)
  private readonly pool: PoolAllocator;
  private readonly unitPieces = new Map<number, { first: number; count: number }>();
  private readonly liveProjectiles = new Set<number>();
  private readonly changedFeatures = new Set<number>(); // slots that differ from the base
  private sequence = 2;
  /** The seek epoch the events written now are tagged with. */
  epoch = 0;

  // base: the block's static bytes (header, map, heights, tables and the
  // feature table as at the start), as patches; only the tables and the
  // feature table are kept (a seek puts them back).
  constructor(base: Patch[], blockBytes: number) {
    this.buffer = new ArrayBuffer(blockBytes);
    this.u8 = new Uint8Array(this.buffer);
    this.u32 = new Uint32Array(this.buffer);
    for (const p of base) this.bytes(p.offset, p.bytes);
    this.layout = layoutOf(this.u8);
    const kept = new Set([...this.layout.tables, this.layout.features]);
    this.base = base
      .filter((p) => kept.has(p.offset))
      .map((p) => ({ ...p, bytes: p.bytes.slice() }));
    this.pool = new PoolAllocator(this.layout.pool.capacity);
    this.word(HeaderField.publishCount / 4, 0);
  }

  get publishCount(): number {
    return this.u32[HeaderField.publishCount / 4] as number;
  }

  get eventsWritten(): number {
    return this.u32[this.layout.events / 4 + EventHeaderWord.written] as number;
  }

  private nextSequence(): number {
    this.sequence += 2;
    return this.sequence >>> 0;
  }

  // One word, by word index.
  private word(index: number, value: number): void {
    this.u32[index] = value;
  }

  // Words from `index` on.
  private words(index: number, values: Uint32Array): void {
    this.u32.set(values, index);
  }

  // `count` words of `values` from `from`, to `index` on. A small range is copied
  // word by word: a view made for `set` is an object, made for each record.
  private copy(index: number, values: Uint32Array, from: number, count: number): void {
    if (count > COPY_BY_VIEW) {
      this.u32.set(values.subarray(from, from + count), index);
      return;
    }
    for (let i = 0; i < count; i++) this.u32[index + i] = values[from + i] as number;
  }

  private bytes(offset: number, values: Uint8Array): void {
    this.u8.set(values, offset);
  }

  // A slot, id or record of the recording must be one that the block has room for: what lies
  // after it is another region, whose counts the renderer goes by.
  private within(index: number, count: number, what: string): void {
    if (index >= count) throw new Error(`${what} ${index} of ${count}`);
  }

  // Applies table record changes (in place, under the table's sequence).
  applyTables(changes: TableChange[]): void {
    for (const c of changes) {
      const table = (this.layout.tables[c.table] as number) / 4;
      this.within(c.record, this.u32[table + TableWord.count] as number, "a changed type");
      const recordsOffset = this.u32[table + TableWord.recordsOffset] as number;
      const recordBytes = this.u32[table + TableWord.recordBytes] as number;
      this.bytes(table * 4 + recordsOffset + c.record * recordBytes, c.bytes);
      this.word(table + TableWord.sequence, this.nextSequence());
    }
  }

  // Puts the tables back as the base has them (before a seek re-applies changes).
  resetTables(): void {
    const tables = new Set(this.layout.tables);
    for (const p of this.base) {
      if (!tables.has(p.offset)) continue;
      this.bytes(p.offset, p.bytes);
      this.word(p.offset / 4 + TableWord.sequence, this.nextSequence());
    }
  }

  // Before a seek: no projectile stays, every feature is as at the start
  // (announced by Feature events, so a reader copies them again).
  resetDynamic(frame: number): void {
    for (const slot of this.liveProjectiles)
      this.writeProjectile({ slot, words: new Uint32Array(PROJECTILE_WORDS) });
    this.liveProjectiles.clear();
    const { offset, recordBytes } = this.layout.featureSlots;
    const baseFeatures = this.base.find((p) => p.offset === this.layout.features);
    const events: number[] = [];
    for (const slot of this.changedFeatures) {
      const at = offset + slot * recordBytes;
      const from = baseFeatures ? at - baseFeatures.offset : -1;
      if (baseFeatures && from >= 0 && from + recordBytes <= baseFeatures.bytes.length)
        this.bytes(at, baseFeatures.bytes.subarray(from, from + recordBytes));
      else this.bytes(at, new Uint8Array(recordBytes));
      this.word(at / 4, this.nextSequence());
      events.push(slot);
    }
    this.changedFeatures.clear();
    this.appendEvents(this.featureEvents(events, frame));
  }

  // A seek's state (a frame that holds everything live at its frame): as a
  // frame, with Feature events for its features, so a reader copies them. They
  // go before the frame's own events (the last frames' explosions), which they
  // would push out of the ring otherwise.
  publishState(s: StreamFrame): void {
    this.writeState(s);
    this.appendEvents(
      this.featureEvents(
        s.features.map((f) => f.slot),
        s.frame,
      ),
    );
    this.appendEvents(s.events);
    this.writeSlot(s);
  }

  publish(s: StreamFrame): void {
    this.writeState(s);
    this.appendEvents(s.events);
    this.writeSlot(s);
  }

  // What a frame changed outside its slot and the event ring.
  private writeState(s: StreamFrame): void {
    for (let i = 0; i < s.pieces.length; i++) this.writePieces(s.pieces[i] as PieceUpdate);
    for (let i = 0; i < s.projectiles.length; i++)
      this.writeProjectile(s.projectiles[i] as SlotWrite);
    const shots = this.layout.projectiles / 4;
    this.word(shots + ProjectileHeaderWord.slotsInUse, s.projectileHeader[0]);
    this.word(shots + ProjectileHeaderWord.liveCount, s.projectileHeader[1]);
    this.word(shots + ProjectileHeaderWord.noRoom, s.projectileHeader[2]);
    for (let i = 0; i < s.features.length; i++) this.writeFeature(s.features[i] as SlotWrite);
    if (s.featureHeader) {
      const features = this.layout.features / 4;
      this.word(features + FeatureHeaderWord.liveCount, s.featureHeader[0]);
      this.word(features + FeatureHeaderWord.writes, this.nextSequence());
    }
    for (let i = 0; i < s.regions.length; i++) this.writeRegion(s.regions[i] as RegionWrite);
  }

  private writeRegion(r: RegionWrite): void {
    const at = this.layout.regions[r.region] as number;
    const room = (this.layout.regionEnds[r.region] as number) - at;
    this.within(r.words.length - 1, room / 4, "a list's word");
    this.words(at / 4, r.words);
  }

  private writeSlot(s: StreamFrame): void {
    const l = this.layout;
    const published = this.publishCount;
    const slot = (l.slotOffset + (published % l.slotCount) * l.slotBytes) / 4;
    const capacity = this.u32[HeaderField.frameSlotCapacity / 4] as number;
    const count = Math.min(s.unitCount, capacity);
    this.word(slot + SlotWord.sequence, this.nextSequence() + 1); // odd: writing
    this.word(slot + SlotWord.frame, s.frame >>> 0);
    this.word(slot + SlotWord.unitCount, count);
    this.word(slot + SlotWord.recordsOffset, SLOT_HEADER_BYTES);
    this.word(slot + SlotWord.eventsEnd, this.eventsWritten);
    this.words(slot + SLOT_HEADER_BYTES / 4, s.units.subarray(0, (count * l.unitRecordBytes) / 4));
    this.word(slot + SlotWord.sequence, this.nextSequence());
    this.word(HeaderField.publishCount / 4, published + 1);
  }

  private writePieces(p: PieceUpdate): void {
    const l = this.layout;
    this.within(p.id, l.maxUnits, "a unit");
    const count = p.countDef & 0xffff;
    let place = this.unitPieces.get(p.id);
    if (place && place.count !== count) {
      this.pool.free(place.first, place.count);
      place = undefined;
    }
    if (!place) {
      const first = count > 0 ? this.pool.allocate(count) : 0;
      place = { first: Math.max(first, 0), count: first < 0 ? 0 : count };
      this.unitPieces.set(p.id, place);
    }
    const entry = (l.directory + p.id * PIECE_ENTRY_BYTES) / 4;
    const recordWords = l.pool.recordBytes / 4;
    this.word(entry, this.nextSequence() + 1);
    this.copy(
      l.pool.offset / 4 + place.first * recordWords,
      p.records,
      0,
      place.count * recordWords,
    );
    this.word(entry + 1, p.entryFrame >>> 0);
    this.word(entry + 2, place.first);
    this.word(entry + 3, ((p.countDef & 0xffff0000) | place.count) >>> 0);
    this.word(entry, this.nextSequence());
  }

  private writeProjectile(w: SlotWrite): void {
    const { offset, recordBytes, capacity } = this.layout.projectileSlots;
    this.within(w.slot, capacity, "a shot");
    const at = (offset + w.slot * recordBytes) / 4;
    this.copy(at + 1, w.words, 1, w.words.length - 1);
    this.word(at, this.nextSequence());
    if (((w.words[PROJECTILE_FLAGS] as number) & ProjectileFlags.Live) !== 0)
      this.liveProjectiles.add(w.slot);
    else this.liveProjectiles.delete(w.slot);
  }

  private writeFeature(w: SlotWrite): void {
    const { offset, recordBytes, capacity } = this.layout.featureSlots;
    this.within(w.slot, capacity, "a feature");
    const at = (offset + w.slot * recordBytes) / 4;
    this.copy(at + 1, w.words, 1, w.words.length - 1);
    this.word(at, this.nextSequence());
    this.changedFeatures.add(w.slot);
  }

  // Feature events naming the slots, so a reader that keeps up copies them.
  private featureEvents(slots: number[], frame: number): Uint32Array {
    const { offset, recordBytes } = this.layout.featureSlots;
    const w = this.layout.eventRecords.recordBytes / 4;
    const out = new Uint32Array(slots.length * w);
    slots.forEach((slot, i) => {
      const packed = this.u32[(offset + slot * recordBytes) / 4 + FEATURE_DEF_TEAM_FLAGS] as number;
      const field = (at: number, mask: number) => (packed >>> shift(at)) & mask;
      const live = (field(FeatureRecord.flags, 0xff) & FeatureFlags.Live) !== 0;
      const change = live ? FeatureEventFlags.Created : FeatureEventFlags.Removed;
      const team = field(FeatureRecord.team, 0xff);
      out[i * w + word(EventRecord.frame)] = frame >>> 0;
      out[i * w + EVENT_TYPE_WORD] =
        (EventType.Feature << shift(EventRecord.type)) |
        (field(FeatureRecord.featureDefId, 0xffff) << shift(EventRecord.weaponDefId));
      out[i * w + EVENT_UNIT_WORD] = slot;
      out[i * w + EVENT_TEAM_WORD] =
        (team << shift(EventRecord.team)) | (change << shift(EventRecord.flags));
    });
    return out;
  }

  // Events published without a frame (a seek's lead-in: effects still drawn).
  publishEvents(events: Uint32Array): void {
    this.appendEvents(events);
  }

  private appendEvents(events: Uint32Array): void {
    const ring = this.layout.events / 4;
    const { offset, recordBytes, capacity } = this.layout.eventRecords;
    const w = recordBytes / 4;
    const n = events.length / w;
    let written = this.eventsWritten;
    this.word(ring + EventHeaderWord.reserved, (written + n) >>> 0);
    for (let e = 0; e < n; e++, written++) {
      const at = (offset + (written % capacity) * recordBytes) / 4;
      this.copy(at, events, e * w, w);
      this.word(at + EVENT_EPOCH_WORD, this.epoch);
    }
    this.word(ring + EventHeaderWord.written, written >>> 0);
  }
}

// Ranges of the piece pool, reused by size like the engine side's.
class PoolAllocator {
  private next = 0;
  private readonly freed = new Map<number, number[]>();
  private readonly capacity: number;

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  allocate(count: number): number {
    const reuse = this.freed.get(count)?.pop();
    if (reuse !== undefined) return reuse;
    if (this.next + count > this.capacity) return -1;
    const first = this.next;
    this.next += count;
    return first;
  }

  free(first: number, count: number): void {
    if (count === 0) return;
    const list = this.freed.get(count) ?? [];
    list.push(first);
    this.freed.set(count, list);
  }
}
