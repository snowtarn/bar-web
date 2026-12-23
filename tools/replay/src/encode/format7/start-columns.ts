// The start file: the block's tables and fixed records before the first frame as named columns
// (docs/recorded-stream-7.md). What is learned later is in the chunks (known-columns.ts).
import {
  Header,
  TableHeader,
  ViewStatus,
} from "../../../../../renderer/ts/scene/dist/interface.js";
import { type Layout, layoutOf } from "../../../../../renderer/ts/stream/src/block/block-layout.ts";
import type { RegionName } from "../../../../../renderer/ts/stream/src/block/new-block.ts";
import {
  ColumnWriter,
  type SchemaWriter,
} from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import { writeRecords } from "../../../../../renderer/ts/stream/src/format7/records.ts";
import { idsColumn, SIZES } from "../../../../../renderer/ts/stream/src/format7/start.ts";
import {
  ONE_RECORDS,
  PRESENT,
  TYPE_TABLES,
  type TypeTable,
} from "../../../../../renderer/ts/stream/src/format7/start-tables.ts";
import { planOf } from "./plans.ts";

const joined = (records: Uint32Array[]) => Uint32Array.from(records.flatMap((r) => [...r]));

/** A block's numbers by their place in bytes. */
class Block {
  readonly layout: Layout;
  private readonly bytes: Uint8Array;
  private readonly view: DataView;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.layout = layoutOf(bytes);
  }

  u32(at: number): number {
    return this.view.getUint32(at, true);
  }

  f32(at: number): number {
    return this.view.getFloat32(at, true);
  }

  /** Where a region begins, by the block's header. */
  regionAt(region: RegionName): number {
    return this.u32(Header[`${region}Offset` as keyof typeof Header]);
  }

  record(at: number, words: number): Uint32Array {
    return new Uint32Array(this.bytes.slice(at, at + 4 * words).buffer);
  }
}

function putTypes(c: ColumnWriter, block: Block, t: TypeTable): void {
  const table = block.regionAt(t.region);
  const count = block.u32(table + TableHeader.count);
  const first = table + block.u32(table + TableHeader.recordsOffset);
  const all = Array.from({ length: count }, (_, id) =>
    block.record(first + id * 4 * t.words, t.words),
  );
  const isThere = (record?: Uint32Array) => ((record?.[t.flagsAt / 4] as number) & PRESENT) !== 0;
  c.put(idsColumn(t), [count]);
  c.put(
    `${t.name}.id`,
    [...all.keys()].filter((id) => isThere(all[id])),
  );
  writeRecords(c, t, joined(all.filter(isThere)));
}

function putSizes(c: ColumnWriter, block: Block): void {
  const { layout } = block;
  const view = block.regionAt("view");
  const players = block.regionAt("players");
  const float = (name: string, value: number) => c.putFloats(name, Float32Array.of(value));
  c.put(SIZES.units, [layout.maxUnits]);
  c.put(SIZES.features, [layout.featureSlots.capacity]);
  c.put(SIZES.shots, [layout.projectileSlots.capacity]);
  c.put(SIZES.players, [block.u32(players + TableHeader.count)]);
  c.put(SIZES.mapWidth, [layout.heightmap.width]);
  c.put(SIZES.mapDepth, [layout.heightmap.height]);
  float(SIZES.squareSize, block.f32(Header.squareSize));
  c.put(SIZES.sightWidth, [block.u32(view + ViewStatus.gridWidth)]);
  c.put(SIZES.sightDepth, [block.u32(view + ViewStatus.gridHeight)]);
  float(SIZES.sightCell, block.f32(view + ViewStatus.gridCellSize));
}

/** @param bytes the block as the game's first frame left it */
export function startFile(bytes: Uint8Array, schema: SchemaWriter): Uint8Array {
  const block = new Block(bytes);
  const c = new ColumnWriter(schema, planOf);
  putSizes(c, block);
  for (const t of TYPE_TABLES) putTypes(c, block, t);
  for (const t of ONE_RECORDS) writeRecords(c, t, block.record(block.regionAt(t.region), t.words));
  return c.finish();
}
