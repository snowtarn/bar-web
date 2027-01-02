// Where the regions of a render interface block are, from its header (the
// offsets in docs/snapshot.md). Only what a recording carries: frame slots,
// pieces, projectiles, events, features, the tables, the regions rewritten
// under their own sequence and the on-request parts. Offsets and
// sizes come from the generated module (render-interface.generated.ts, made
// from interface/src/definition); record sizes are read from the block, never
// assumed.
import {
  EventRecord,
  EventRingHeader,
  FeatureTableHeader,
  FrameSlotHeader,
  Header,
  PieceDirectoryEntry,
  PlaybackStatus,
  ProjectileTableHeader,
  TableHeader,
  TerrainChangeRecord,
  TerrainLogHeader,
} from "../../../scene/dist/interface.js";

export const HeaderField = Header;

type Offsets = { readonly bytes: number } & Record<string, number>;
type Words<T> = { readonly [K in Exclude<keyof T, "bytes">]: number };

/** A record's 32-bit fields as word indices (for records of whole words). */
export function wordIndices<T extends Offsets>(record: T): Words<T> {
  const entries = Object.entries(record).filter(([name]) => name !== "bytes");
  return Object.fromEntries(entries.map(([name, offset]) => [name, offset / 4])) as Words<T>;
}

// Words of the headers of the frame slot, the projectile table, the event ring,
// the feature table and the tables, and of the playback status.
export const SlotWord = wordIndices(FrameSlotHeader);
export const ProjectileHeaderWord = wordIndices(ProjectileTableHeader);
export const EventHeaderWord = wordIndices(EventRingHeader);
export const PlaybackStatusWord = wordIndices(PlaybackStatus);
export const EVENT_EPOCH_WORD = EventRecord.epoch / 4;
export const FeatureHeaderWord = wordIndices(FeatureTableHeader);
export const TableWord = wordIndices(TableHeader);
export const TerrainLogWord = wordIndices(TerrainLogHeader);
export const TERRAIN_LOG_HEADER_BYTES = TerrainLogHeader.bytes;
export const TERRAIN_CHANGE_BYTES = TerrainChangeRecord.bytes;
export const PIECE_ENTRY_BYTES = PieceDirectoryEntry.bytes;
export const SLOT_HEADER_BYTES = FrameSlotHeader.bytes;
// The projectile table's, the event ring's and the feature table's headers
// are the same size (block-layout.test.ts checks).
export const TABLE_HEADER_BYTES = ProjectileTableHeader.bytes;

// The tables (their record changes are in the chunks), in this order
// everywhere in a recording.
export const TABLE_FIELDS = [
  HeaderField.unitDefsOffset,
  HeaderField.teamsOffset,
  HeaderField.weaponDefsOffset,
  HeaderField.featureDefsOffset,
  HeaderField.iconTypesOffset,
  HeaderField.soundItemsOffset,
] as const;

// Regions rewritten whole under their own sequence (their first word), carried
// in the chunks as they are (engine/recorder/RecorderBlockDiff.cpp, REGIONS).
export const REGION_FIELDS = [
  HeaderField.buildersOffset,
  HeaderField.teamStatesOffset,
  HeaderField.playersOffset,
  HeaderField.teamStatisticsOffset,
  HeaderField.gameEventsOffset,
] as const;

// Regions written once, before the first frame.
export const ONCE_FIELDS = [
  HeaderField.mapInfoOffset,
  HeaderField.lightingOffset,
  HeaderField.heightmapOffset,
  HeaderField.groundOffset,
  HeaderField.viewOffset,
  HeaderField.waterOffset,
] as const;

export interface Area {
  offset: number; // of the first record
  recordBytes: number;
  capacity: number;
}

export interface Layout {
  blockBytes: number;
  maxUnits: number;
  unitRecordBytes: number;
  slotOffset: number;
  slotBytes: number;
  slotCount: number;
  directory: number;
  pool: Area;
  projectiles: number; // the table's header
  projectileSlots: Area;
  events: number; // the ring's header
  eventRecords: Area;
  features: number; // the table's header
  featureSlots: Area;
  tables: number[]; // the tables' offsets (TABLE_FIELDS order)
  regions: number[]; // REGION_FIELDS order
  regionEnds: number[]; // where the next part of the block starts
  view: number; // the view's status
  viewRequest: number;
  details: number; // the details answer
  detailsRequest: number;
  orders: number; // the orders answer
  ordersRequest: number;
  heightmap: { offset: number; width: number; height: number };
  terrain: number; // the terrain log's header
}

function word(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, true);
}

const OFFSET_FIELDS = Object.entries(HeaderField)
  .filter(([name]) => name.endsWith("Offset"))
  .map(([, field]) => field);

// The layout of a block whose first bytes (at least its header and the headers
// of its projectile table, event ring and feature table) are in `block`.
export function layoutOf(block: Uint8Array): Layout {
  const at = (field: number) => word(block, field);
  const area = (table: number, offsetWord: number, bytesWord: number, capacity: number) => ({
    offset: table + word(block, table + offsetWord * 4),
    recordBytes: word(block, table + bytesWord * 4),
    capacity,
  });
  const starts = [...OFFSET_FIELDS.map(at), at(HeaderField.blockBytes)];
  const endOf = (start: number) => Math.min(...starts.filter((s) => s > start));
  const projectiles = at(HeaderField.projectilesOffset);
  const events = at(HeaderField.eventsOffset);
  const features = at(HeaderField.featuresOffset);
  return {
    blockBytes: at(HeaderField.blockBytes),
    maxUnits: at(HeaderField.maxUnits),
    unitRecordBytes: at(HeaderField.unitRecordBytes),
    slotOffset: at(HeaderField.frameSlotOffset),
    slotBytes: at(HeaderField.frameSlotBytes),
    slotCount: at(HeaderField.frameSlotCount),
    directory: at(HeaderField.pieceDirectoryOffset),
    pool: {
      offset: at(HeaderField.piecePoolOffset),
      recordBytes: at(HeaderField.pieceRecordBytes),
      capacity: at(HeaderField.piecePoolCapacity),
    },
    projectiles,
    projectileSlots: area(
      projectiles,
      ProjectileHeaderWord.recordsOffset,
      ProjectileHeaderWord.recordBytes,
      word(block, projectiles + ProjectileHeaderWord.capacity * 4),
    ),
    events,
    eventRecords: area(
      events,
      EventHeaderWord.recordsOffset,
      EventHeaderWord.recordBytes,
      word(block, events + EventHeaderWord.capacity * 4),
    ),
    features,
    featureSlots: area(
      features,
      FeatureHeaderWord.recordsOffset,
      FeatureHeaderWord.recordBytes,
      word(block, features + FeatureHeaderWord.capacity * 4),
    ),
    tables: TABLE_FIELDS.map((field) => at(field)),
    regions: REGION_FIELDS.map((field) => at(field)),
    regionEnds: REGION_FIELDS.map((field) => endOf(at(field))),
    view: at(HeaderField.viewOffset),
    viewRequest: at(HeaderField.viewRequestOffset),
    details: at(HeaderField.detailsOffset),
    detailsRequest: at(HeaderField.detailsRequestOffset),
    orders: at(HeaderField.ordersOffset),
    ordersRequest: at(HeaderField.ordersRequestOffset),
    heightmap: {
      offset: at(HeaderField.heightmapOffset),
      width: at(HeaderField.heightmapWidth),
      height: at(HeaderField.heightmapHeight),
    },
    terrain: at(HeaderField.terrainOffset),
  };
}
