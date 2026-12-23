import assert from "node:assert/strict";
import { test } from "node:test";
import { Header, TableHeader } from "../../../../../renderer/ts/scene/dist/interface.js";
import { BlockWriter } from "../../../../../renderer/ts/stream/src/block/block-writer.ts";
import type { RegionName } from "../../../../../renderer/ts/stream/src/block/new-block.ts";
import { StreamDecoder } from "../../../../../renderer/ts/stream/src/decode/decoder.ts";
import {
  ColumnWriter,
  SchemaWriter,
} from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import { readStart } from "../../../../../renderer/ts/stream/src/format7/start.ts";
import {
  ONE_RECORDS,
  TYPE_TABLES,
} from "../../../../../renderer/ts/stream/src/format7/start-tables.ts";
import { FIXTURE } from "../../../../../renderer/ts/stream/src/testing/recording.ts";
import { game, recording7 } from "../../testing/format7-game.ts";
import { planOf } from "./plans.ts";
import { startFile } from "./start-columns.ts";

/** The fixture block's start file. */
function written() {
  const schema = new SchemaWriter();
  return { schema, file: startFile(FIXTURE, schema) };
}

/** The block a reader makes of a start file. */
function blockOf({ schema, file }: ReturnType<typeof written>): Uint8Array {
  const { base, blockBytes } = readStart(file, schema.columns);
  return new BlockWriter(base, blockBytes).u8;
}

/** The bytes of a region from `from` on: how many, and which. */
function regionOf(block: Uint8Array, region: RegionName, from: number, bytes: number): Uint8Array {
  const field = Header[`${region}Offset` as keyof typeof Header];
  const at = new DataView(block.buffer, block.byteOffset).getUint32(field, true) + from;
  return block.slice(at, at + bytes);
}

/** All records of the types' tables and those there is one of, by region. */
function recordsOf(block: Uint8Array): Map<string, Uint8Array> {
  const types = TYPE_TABLES.map(({ region, words }) => {
    const head = new DataView(regionOf(block, region, 0, TableHeader.bytes).buffer);
    const count = head.getUint32(TableHeader.count, true);
    return [region, regionOf(block, region, TableHeader.bytes, count * words * 4)] as const;
  });
  const ones = ONE_RECORDS.map(
    ({ region, words }) => [region, regionOf(block, region, 0, words * 4)] as const,
  );
  return new Map([...types, ...ones]);
}

test("the game's tables come back as they were", () => {
  assert.deepEqual(recordsOf(blockOf(written())), recordsOf(FIXTURE));
});

test("a column the player does not know is passed over", () => {
  const { schema, file } = written();
  const more = new ColumnWriter(schema, planOf);
  more.put("unitType.mood", [1, 2, 3]);
  const both = { schema, file: Buffer.concat([file, more.finish()]) };
  assert.deepEqual(blockOf(both), blockOf({ schema, file }));
});

/** The start file without a column, as an encoder that does not write it would leave it. */
function without(name: string) {
  const start = written();
  const column = start.schema.columns.find((c) => c.name === name);
  assert.ok(column, `${name} is written`);
  column.name = "game.mood";
  return start;
}

test("a column that is not there has its default, and the others stay", () => {
  const [all, some] = [
    recordsOf(blockOf(written())),
    recordsOf(blockOf(without("weaponType.range"))),
  ];
  assert.notDeepEqual(some.get("weaponDefs"), all.get("weaponDefs"));
  for (const [region, records] of all)
    if (region !== "weaponDefs") assert.deepEqual(some.get(region), records, region);
  assert.deepEqual(blockOf(without("map.squareSize")), blockOf(written()));
});

test("any column may be missing but the map's size and the ids of the rows", () => {
  const needed = /^map\.(width|depth)$|\.id$/;
  const names = written().schema.columns.map((c) => c.name);
  for (const name of names.filter((n) => !needed.test(n)))
    assert.doesNotThrow(() => blockOf(without(name)), name);
});

test("a recording made through another render interface opens", async () => {
  const source = recording7(
    game(3, () => ({})),
    { chunkFrames: 3, interfaceVersion: 99 },
  );
  const decoder = await StreamDecoder.open(source);
  assert.ok(await decoder.next());
});

test("a start that does not say how large the map is, is refused", () => {
  assert.throws(() => blockOf(without("map.width")), /how large its map is/);
});
