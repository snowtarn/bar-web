// A render interface block made without an engine, as the engine's own Block makes it
// (engine/render-interface/RenderInterfaceBlock.cpp): where its regions lie for given sizes, its
// header, and the heads that a reader needs before the first frame.
import {
  BlockRegions,
  EventRecord,
  EventRingHeader,
  FeatureRecord,
  FeatureTableHeader,
  FRAME_SLOTS,
  Header,
  LAYOUT_VERSION,
  MAGIC,
  PieceRecord,
  ProjectileRecord,
  ProjectileTableHeader,
  REGION_ALIGNMENT,
  SLOT_RECORDS_PER_UNIT,
  State,
  TableHeader,
  TerrainChangeRecord,
  TerrainLogHeader,
  UnitRecord,
  ViewStatus,
} from "../../../scene/dist/interface.js";
import { atMost, MAX_BLOCK_BYTES } from "../format7/limits.ts";
import type { Patch } from "./block-writer.ts";

type Region = (typeof BlockRegions)[number];
export type RegionName = Region["name"];
type Count = Region["count"][number];

/** How much of each thing a block has room for. */
export type Capacities = Record<Extract<Count, string>, number>;

export interface BlockSizes extends Capacities {
  squareSize: number; // elmos between heights
  gridCellSize: number; // elmos per cell of the view's grid
}

export interface Placement {
  at: Record<RegionName, number>;
  slotBytes: number;
  blockBytes: number;
}

/** A region's content before the first frame, at its start. */
export type Contents = Partial<Record<RegionName, Uint8Array>>;

const aligned = (at: number) => Math.ceil(at / REGION_ALIGNMENT) * REGION_ALIGNMENT;

function bytesOf(region: Region, sizes: Capacities): number {
  const factors: readonly Count[] = region.count;
  const elements = factors.reduce<number>(
    (n, c) => n * (typeof c === "number" ? c : sizes[c]),
    region.element,
  );
  return region.head + elements;
}

export function placeRegions(sizes: Capacities): Placement {
  const at = {} as Record<RegionName, number>;
  let end: number = Header.bytes;
  let slotBytes = 0;
  for (const region of BlockRegions) {
    const bytes = bytesOf(region, sizes);
    at[region.name] = region.packed ? end : aligned(end);
    if (region.name === "frameSlot") slotBytes = aligned(bytes);
    end = at[region.name] + ("copies" in region ? region.copies * aligned(bytes) : bytes);
  }
  return { at, slotBytes, blockBytes: aligned(end) };
}

type Fields = { readonly bytes: number } & Record<string, number>;

/** A record with these whole numbers and floats, the rest 0. */
function record<T extends Fields>(
  of: T,
  whole: { [K in keyof T]?: number },
  floats: { [K in keyof T]?: number } = {},
): Uint8Array {
  const view = new DataView(new ArrayBuffer(of.bytes));
  for (const [name, value] of Object.entries(whole))
    view.setUint32(of[name] as number, value as number, true);
  for (const [name, value] of Object.entries(floats))
    view.setFloat32(of[name] as number, value as number, true);
  return new Uint8Array(view.buffer);
}

function headerOf(sizes: BlockSizes, { at, slotBytes, blockBytes }: Placement): Uint8Array {
  const offsets = Object.entries(at)
    .map(([name, offset]) => [`${name}Offset`, offset])
    .filter(([field]) => (field as string) in Header);
  const whole = {
    ...Object.fromEntries(offsets),
    magic: MAGIC,
    version: LAYOUT_VERSION,
    headerBytes: Header.bytes,
    blockBytes,
    state: State.Running,
    maxUnits: sizes.maxUnits,
    unitRecordBytes: UnitRecord.bytes,
    frameSlotCount: FRAME_SLOTS,
    frameSlotBytes: slotBytes,
    frameSlotCapacity: SLOT_RECORDS_PER_UNIT * sizes.maxUnits,
    heightmapWidth: sizes.heightmapWidth,
    heightmapHeight: sizes.heightmapHeight,
    piecePoolCapacity: sizes.pieceCapacity,
    pieceRecordBytes: PieceRecord.bytes,
  };
  return record<Fields>(Header, whole, { squareSize: sizes.squareSize });
}

const NOBODY = 0xffffffff; // -1: no ally team, no frame

function viewStatus(sizes: BlockSizes, { at }: Placement): Uint8Array {
  return record(
    ViewStatus,
    {
      allyTeam: NOBODY,
      sinceFrame: NOBODY,
      unitFlagsOffset: at.viewUnitFlags - at.view,
      unitFlagsCapacity: sizes.maxUnits,
      gridOffset: at.viewGrid - at.view,
      gridWidth: sizes.gridWidth,
      gridHeight: sizes.gridHeight,
      radarOffset: at.viewRadar - at.view,
      radarCapacity: sizes.maxUnits,
    },
    { gridCellSize: sizes.gridCellSize },
  );
}

const records = (head: Fields, of: Fields, capacity: number) => ({
  capacity,
  recordBytes: of.bytes,
  recordsOffset: head.bytes,
});

/** The heads that say how much a region holds. */
function heads(sizes: BlockSizes, placement: Placement): Contents {
  return {
    projectiles: record(
      ProjectileTableHeader,
      records(ProjectileTableHeader, ProjectileRecord, sizes.projectileCapacity),
    ),
    events: record(EventRingHeader, records(EventRingHeader, EventRecord, sizes.eventCapacity)),
    features: record(
      FeatureTableHeader,
      records(FeatureTableHeader, FeatureRecord, sizes.featureCapacity),
    ),
    terrain: record(TerrainLogHeader, {
      ...records(TerrainLogHeader, TerrainChangeRecord, sizes.terrainChangeCapacity),
      frame: NOBODY,
    }),
    view: viewStatus(sizes, placement),
  };
}

/** A block with `contents`, as patches of an empty one. */
export function newBlock(sizes: BlockSizes, contents: Contents) {
  const placement = placeRegions(sizes);
  atMost(MAX_BLOCK_BYTES, placement.blockBytes, "bytes for the game's state");
  const patches = Object.entries({ ...heads(sizes, placement), ...contents }).map(
    ([name, bytes]): Patch => ({ offset: placement.at[name as RegionName], bytes }),
  );
  const base = [{ offset: 0, bytes: headerOf(sizes, placement) }, ...patches];
  return { base, blockBytes: placement.blockBytes };
}

/** A table's head and its `count` records. */
export function tableBytes(recordBytes: number, records: Uint8Array): Uint8Array {
  const out = new Uint8Array(TableHeader.bytes + records.length);
  const count = records.length / recordBytes;
  out.set(
    record(TableHeader, {
      sequence: 2,
      count,
      recordBytes,
      recordsOffset: TableHeader.bytes,
    }),
  );
  out.set(records, TableHeader.bytes);
  return out;
}
