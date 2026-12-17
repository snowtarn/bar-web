// A compact copy of a render interface block: everything up to the frame slots
// as it is, then the latest complete frame alone in slot 0 (slot 1 empty), with
// the slots' capacity cut to that frame's unit count, then the piece directory
// with entries only for that frame's units, and a pool with only their pieces,
// then the weapon definition table, the projectile slots in use and the latest
// events (at most DUMP_EVENTS, the ring's count kept), then the feature
// definition table and the feature table as they are, then the icon type table
// as it is, the builder list's records in use and the ground record (if the
// block has one), then the team states, the players, the view request, the view
// (its radar errors cut to those in use), the details request and the details
// answer, then the team statistics and the game event log, then the sound item
// table, the water, the orders request and answer and the terrain log as they
// are (the heightmap, before the slots, holds the current heights). The copy is itself a valid
// block (same version), so a reader reads it like the engine's: a dump for tests
// that draw a fixed frame without an engine. Asset answers are not copied (their
// bytes are outside the block).
import {
  AssetResponse,
  BUILDER_RECORD_WORDS,
  BuilderList,
  Details,
  DetailsRequest,
  EVENT_RECORD_WORDS,
  EventRing,
  FeatureTable,
  FrameSlot,
  GameEvents,
  Ground,
  Header,
  OrdersAnswer,
  OrdersRequest,
  PIECE_RECORD_WORDS,
  PieceEntry,
  PROJECTILE_RECORD_WORDS,
  ProjectileTable,
  Table,
  TeamStates,
  TeamStatistics,
  TerrainLog,
  UNIT_RECORD_WORDS,
  UnitWord,
  ViewPart,
  ViewRequest,
  ViewStatus,
  Water,
} from "./layout.ts";

const TABLE_HEADER_BYTES = 32; // projectile table and event ring headers
const DUMP_EVENTS = 1024; // a power of two
const ALIGN = 64;

const align = (n: number) => Math.ceil(n / ALIGN) * ALIGN;

// The latest complete frame's slot header and records, or null if it is being written.
function latestSlot(u32: Uint32Array, slotWords: number[]): Uint32Array | null {
  const published = Atomics.load(u32, Header.publishCount / 4);
  if (published === 0) return null;
  const slot = slotWords[(published - 1) % slotWords.length];
  const before = Atomics.load(u32, slot + FrameSlot.sequence / 4);
  if ((before & 1) !== 0) return null;
  const count = u32[slot + FrameSlot.unitCount / 4];
  const words = u32.slice(slot, slot + FrameSlot.bytes / 4 + count * UNIT_RECORD_WORDS);
  return Atomics.load(u32, slot + FrameSlot.sequence / 4) === before ? words : null;
}

export function compactBlockCopy(buffer: ArrayBufferLike, blockOffset: number): Uint8Array | null {
  const header = new Uint32Array(buffer, blockOffset, 64);
  const word = (field: number) => header[field / 4];
  const slotOffset = word(Header.frameSlotOffset);
  const u32 = new Uint32Array(buffer, blockOffset, word(Header.blockBytes) / 4);
  const stride = word(Header.frameSlotBytes) / 4;
  const slots = Array.from(
    { length: word(Header.frameSlotCount) },
    (_, i) => slotOffset / 4 + i * stride,
  );
  const frame = latestSlot(u32, slots);
  if (frame === null) return null;
  const count = frame[FrameSlot.unitCount / 4];
  const slotBytes = align(FrameSlot.bytes + Math.max(1, count) * UNIT_RECORD_WORDS * 4);
  const pieces = framePieces(u32, header, frame);
  const directoryOffset = slotOffset + 2 * slotBytes;
  const poolOffset = align(directoryOffset + pieces.directory.byteLength);
  const shots = [
    region(u32, header, Header.weaponDefsOffset, Table),
    projectileTable(u32, header),
    eventRing(u32, header),
    region(u32, header, Header.featureDefsOffset, Table),
    region(u32, header, Header.featuresOffset, { ...FeatureTable, count: FeatureTable.capacity }),
    region(u32, header, Header.iconTypesOffset, Table),
    builderList(u32, header),
    groundRecord(u32, header),
    region(u32, header, Header.teamStatesOffset, TeamStates),
    region(u32, header, Header.playersOffset, Table),
    fixedRecord(u32, header, Header.viewRequestOffset, ViewRequest.bytes),
    viewRecord(u32, header),
    fixedRecord(u32, header, Header.detailsRequestOffset, DetailsRequest.bytes),
    fixedRecord(u32, header, Header.detailsOffset, Details.bytes),
    region(u32, header, Header.teamStatisticsOffset, TeamStatistics, TABLE_HEADER_BYTES),
    region(u32, header, Header.gameEventsOffset, GameEvents, TABLE_HEADER_BYTES),
    region(u32, header, Header.soundItemsOffset, Table),
    fixedRecord(u32, header, Header.waterOffset, Water.bytes),
    fixedRecord(u32, header, Header.ordersRequestOffset, OrdersRequest.bytes),
    fixedRecord(u32, header, Header.ordersOffset, OrdersAnswer.bytes),
    region(
      u32,
      header,
      Header.terrainOffset,
      { ...TerrainLog, count: TerrainLog.capacity },
      TABLE_HEADER_BYTES,
    ),
  ];
  const shotOffsets: number[] = [];
  let end = align(poolOffset + pieces.pool.byteLength);
  for (const words of shots) {
    shotOffsets.push(end);
    end = align(end + words.byteLength);
  }
  const copy = new Uint8Array(end);
  copy.set(new Uint8Array(buffer, blockOffset, slotOffset));
  const out = new Uint32Array(copy.buffer);
  out[Header.blockBytes / 4] = copy.length;
  out[Header.frameSlotBytes / 4] = slotBytes;
  out[Header.frameSlotCapacity / 4] = Math.max(1, count);
  out[Header.publishCount / 4] = 1;
  out.set(frame, slotOffset / 4);
  out[slotOffset / 4 + FrameSlot.sequence / 4] = 2;
  out[(slotOffset + slotBytes) / 4 + FrameSlot.recordsOffset / 4] = FrameSlot.bytes;
  out.set(pieces.directory, directoryOffset / 4);
  out.set(pieces.pool, poolOffset / 4);
  out[Header.pieceDirectoryOffset / 4] = directoryOffset;
  out[Header.piecePoolOffset / 4] = poolOffset;
  out[Header.piecePoolCapacity / 4] = pieces.pool.length / PIECE_RECORD_WORDS;
  const shotFields = [
    Header.weaponDefsOffset,
    Header.projectilesOffset,
    Header.eventsOffset,
    Header.featureDefsOffset,
    Header.featuresOffset,
    Header.iconTypesOffset,
    Header.buildersOffset,
    Header.groundOffset,
    Header.teamStatesOffset,
    Header.playersOffset,
    Header.viewRequestOffset,
    Header.viewOffset,
    Header.detailsRequestOffset,
    Header.detailsOffset,
    Header.teamStatisticsOffset,
    Header.gameEventsOffset,
    Header.soundItemsOffset,
    Header.waterOffset,
    Header.ordersRequestOffset,
    Header.ordersOffset,
    Header.terrainOffset,
  ];
  shots.forEach((words, i) => {
    if (words.length === 0) return; // a record the block does not have
    out.set(words, (shotOffsets[i] as number) / 4);
    out[(shotFields[i] as number) / 4] = shotOffsets[i] as number;
  });
  const answer = word(Header.assetResponseOffset);
  copy.fill(0, answer + AssetResponse.requestSequence, answer + 32); // its bytes are not in the copy
  return copy;
}

const ENTRY_WORDS = PieceEntry.bytes / 4;

// The directory with the frame's units' entries (records renumbered from 0 in
// the frame's order) and their records; an entry being written is left empty.
function framePieces(u32: Uint32Array, header: Uint32Array, frame: Uint32Array) {
  const maxUnits = header[Header.maxUnits / 4] as number;
  const directoryAt = (header[Header.pieceDirectoryOffset / 4] as number) / 4;
  const poolAt = (header[Header.piecePoolOffset / 4] as number) / 4;
  const directory = new Uint32Array(maxUnits * ENTRY_WORDS);
  const records: Uint32Array[] = [];
  let next = 0;
  const count = frame[FrameSlot.unitCount / 4] as number;
  for (let r = 0; r < count; r++) {
    const id = frame[FrameSlot.bytes / 4 + r * UNIT_RECORD_WORDS + UnitWord.id] as number;
    if (id >= maxUnits) continue;
    const at = directoryAt + id * ENTRY_WORDS;
    const before = Atomics.load(u32, at);
    const entry = u32.slice(at, at + ENTRY_WORDS);
    const pieces = (entry[PieceEntry.countDef / 4] as number) & 0xffff;
    const first = entry[PieceEntry.firstRecord / 4] as number;
    const words = u32.slice(
      poolAt + first * PIECE_RECORD_WORDS,
      poolAt + (first + pieces) * PIECE_RECORD_WORDS,
    );
    if ((before & 1) !== 0 || Atomics.load(u32, at) !== before) continue;
    entry[PieceEntry.firstRecord / 4] = next;
    directory.set(entry, id * ENTRY_WORDS);
    records.push(words);
    next += pieces;
  }
  const pool = new Uint32Array(Math.max(1, next) * PIECE_RECORD_WORDS);
  let at = 0;
  for (const words of records) {
    pool.set(words, at);
    at += words.length;
  }
  return { directory, pool };
}

// A region of a header and `count` records as it is, at least `minBytes`; none
// in a block without it. A header never written (a recording's block before the
// region's first write) is copied as it is: zeros.
function region(
  u32: Uint32Array,
  header: Uint32Array,
  field: number,
  layout: { count: number; recordBytes: number; recordsOffset: number },
  minBytes = 0,
): Uint32Array {
  const at = (header[field / 4] as number) / 4;
  if (at === 0) return new Uint32Array(0);
  const bytes = Math.max(
    minBytes,
    (u32[at + layout.recordsOffset / 4] as number) +
      (u32[at + layout.count / 4] as number) * (u32[at + layout.recordBytes / 4] as number),
  );
  return u32.slice(at, at + bytes / 4);
}

// A table's header and its first `used` records, its capacity cut to them.
function cutTable(
  u32: Uint32Array,
  at: number,
  used: number,
  recordWords: number,
  layout: { capacity: number; recordsOffset: number },
): Uint32Array {
  const records = at + (u32[at + layout.recordsOffset / 4] as number) / 4;
  const words = new Uint32Array(TABLE_HEADER_BYTES / 4 + Math.max(1, used) * recordWords);
  words.set(u32.subarray(at, at + TABLE_HEADER_BYTES / 4));
  words.set(u32.subarray(records, records + used * recordWords), TABLE_HEADER_BYTES / 4);
  words[layout.capacity / 4] = Math.max(1, used);
  words[layout.recordsOffset / 4] = TABLE_HEADER_BYTES;
  return words;
}

// The builder list's header and its records in use.
function builderList(u32: Uint32Array, header: Uint32Array): Uint32Array {
  const at = (header[Header.buildersOffset / 4] as number) / 4;
  const count = u32[at + BuilderList.count / 4] as number;
  return cutTable(u32, at, count, BUILDER_RECORD_WORDS, BuilderList);
}

// The ground record as it is; none if the block has none.
function groundRecord(u32: Uint32Array, header: Uint32Array): Uint32Array {
  const offset = header[Header.groundOffset / 4] as number;
  if (offset === 0) return new Uint32Array(0);
  return u32.slice(offset / 4, (offset + Ground.bytes) / 4);
}

// A record of fixed size as it is.
function fixedRecord(u32: Uint32Array, header: Uint32Array, field: number, bytes: number) {
  const at = (header[field / 4] as number) / 4;
  return u32.slice(at, at + bytes / 4);
}

// The view: its status, unit flags and grid as they are, its radar errors
// cut to those in use.
function viewRecord(u32: Uint32Array, header: Uint32Array): Uint32Array {
  const at = (header[Header.viewOffset / 4] as number) / 4;
  const radar = (u32[at + ViewStatus.radarOffset / 4] as number) / 4;
  const used = u32[at + radar + ViewPart.count / 4] as number;
  const words = u32.slice(at, at + radar + ViewPart.bytes / 4 + Math.max(1, used) * 4);
  words[ViewStatus.radarCapacity / 4] = Math.max(1, used);
  return words;
}

// The projectile table's header and its slots in use.
function projectileTable(u32: Uint32Array, header: Uint32Array): Uint32Array {
  const at = (header[Header.projectilesOffset / 4] as number) / 4;
  const used = u32[at + ProjectileTable.slotsInUse / 4] as number;
  return cutTable(u32, at, used, PROJECTILE_RECORD_WORDS, ProjectileTable);
}

// The event ring with its latest DUMP_EVENTS events, each at its count modulo
// the new capacity, so that the counts (written, reserved) stay as they were.
function eventRing(u32: Uint32Array, header: Uint32Array): Uint32Array {
  const at = (header[Header.eventsOffset / 4] as number) / 4;
  const capacity = u32[at + EventRing.capacity / 4] as number;
  const written = u32[at + EventRing.written / 4] as number;
  const records = at + (u32[at + EventRing.recordsOffset / 4] as number) / 4;
  const words = new Uint32Array(TABLE_HEADER_BYTES / 4 + DUMP_EVENTS * EVENT_RECORD_WORDS);
  words.set(u32.subarray(at, at + TABLE_HEADER_BYTES / 4));
  words[EventRing.capacity / 4] = DUMP_EVENTS;
  words[EventRing.recordsOffset / 4] = TABLE_HEADER_BYTES;
  words[EventRing.reserved / 4] = written;
  const first = Math.max(0, written - Math.min(capacity, DUMP_EVENTS));
  for (let n = first; n < written; n++) {
    const from = records + (n % capacity) * EVENT_RECORD_WORDS;
    const to = TABLE_HEADER_BYTES / 4 + (n % DUMP_EVENTS) * EVENT_RECORD_WORDS;
    words.set(u32.subarray(from, from + EVENT_RECORD_WORDS), to);
  }
  return words;
}
