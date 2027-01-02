// The start file: the game and its map before the first frame, as columns (start-tables.ts). A
// reader makes the render interface's block of them itself, with room for what the recording says
// there is (new-block.ts). So a recording outlives the interface it was made with.
import type { Patch } from "../block/block-writer.ts";
import { type BlockSizes, type Contents, newBlock, tableBytes } from "../block/new-block.ts";
import { type ColumnInfo, ColumnReader } from "./columns.ts";
import { atMost, MAX_IDS } from "./limits.ts";
import { readRecords, type Table } from "./records.ts";
import { ONE_RECORDS, PRESENT, TYPE_TABLES, type TypeTable } from "./start-tables.ts";

export interface Start {
  base: Patch[];
  blockBytes: number;
}

/** One number each: how much there can be, and the shape of the map. */
export const SIZES = {
  units: "game.units",
  features: "game.features",
  shots: "game.shots",
  players: "game.players",
  mapWidth: "map.width",
  mapDepth: "map.depth",
  squareSize: "map.squareSize",
  sightWidth: "sight.width",
  sightDepth: "sight.depth",
  sightCell: "sight.cell",
} as const;

/** How many ids there can be of a table's things. */
export const idsColumn = (t: TypeTable) => `${t.name}.ids`;

// What a recording without the number means.
const UNITS = 32000;
const FEATURES = 32000;
const SHOTS = 16384;
const PLAYERS = 256;
const SQUARE = 8;

// The room this player gives what a recording says nothing of.
const PIECES_PER_UNIT = 8;
const EVENTS = 65536;
const MARKS = 4096;
const TERRAIN_CHANGES = 4096;

const bytesOf = (words: Uint32Array) =>
  new Uint8Array(words.buffer, words.byteOffset, words.byteLength);

/** Rows of a table as the interface's records, which say that they are there and which they are. */
export function typeRecords(
  c: ColumnReader,
  t: TypeTable,
  rows: Table,
  ids: Uint32Array,
): Uint32Array {
  const records = readRecords(c, rows, ids.length);
  ids.forEach((id, k) => {
    const at = k * t.words;
    if (t.idAt !== null) records[at + t.idAt / 4] = id;
    records[at + t.flagsAt / 4] = (records[at + t.flagsAt / 4] as number) | PRESENT;
  });
  return records;
}

/** A table's records by their ids, those of the ids between them empty. */
function readTypes(c: ColumnReader, t: TypeTable): Uint32Array {
  const ids = c.values(`${t.name}.id`);
  const records = typeRecords(c, t, t, ids);
  const highest = ids.reduce((most, id) => Math.max(most, id), -1);
  const count = Math.max(highest + 1, c.values(idsColumn(t))[0] ?? 0);
  const byId = new Uint32Array(atMost(MAX_IDS, count, `ids of ${t.name}`) * t.words);
  ids.forEach((id, k) => {
    byId.set(records.subarray(k * t.words, (k + 1) * t.words), id * t.words);
  });
  return byId;
}

// Loops over the map go by these, so 0 or next to it would not end.
function gridStep(step: number, what: string): number {
  if (step >= 1 && step <= 4096) return step;
  throw new Error(`${what} of ${step} elmos`);
}

function sizesOf(c: ColumnReader, counts: Record<string, number>): BlockSizes {
  const one = (name: string, missing: number) => c.values(name)[0] ?? missing;
  const float = (name: string, missing: number) => c.floats(name)[0] ?? missing;
  const maxUnits = one(SIZES.units, UNITS);
  const count = (name: string) => counts[name] as number;
  return {
    maxUnits,
    heightmapWidth: one(SIZES.mapWidth, 0),
    heightmapHeight: one(SIZES.mapDepth, 0),
    squareSize: gridStep(float(SIZES.squareSize, SQUARE), "map squares"),
    unitDefCount: count("unitType"),
    teamCount: count("teamInfo"),
    weaponDefCount: count("weaponType"),
    featureDefCount: count("featureType"),
    iconTypeCount: count("icon"),
    soundItemCount: count("soundType"),
    playerCount: one(SIZES.players, PLAYERS),
    projectileCapacity: one(SIZES.shots, SHOTS),
    featureCapacity: one(SIZES.features, FEATURES),
    gridWidth: one(SIZES.sightWidth, 0),
    gridHeight: one(SIZES.sightDepth, 0),
    gridCellSize: float(SIZES.sightCell, 0),
    pieceCapacity: PIECES_PER_UNIT * maxUnits,
    builderCapacity: maxUnits,
    eventCapacity: EVENTS,
    gameEventCapacity: MARKS,
    terrainChangeCapacity: TERRAIN_CHANGES,
  };
}

export function readStart(bytes: Uint8Array, schema: ColumnInfo[]): Start {
  const c = new ColumnReader(schema, bytes);
  const isMap = (side: string) => (c.values(side)[0] ?? 0) >= 2;
  if (!isMap(SIZES.mapWidth) || !isMap(SIZES.mapDepth))
    throw new Error("a recording's start that does not say how large its map is");
  const contents: Contents = {};
  const counts: Record<string, number> = {};
  for (const t of TYPE_TABLES) {
    const records = readTypes(c, t);
    counts[t.name] = records.length / t.words;
    contents[t.region] = tableBytes(4 * t.words, bytesOf(records));
  }
  for (const t of ONE_RECORDS) contents[t.region] = bytesOf(readRecords(c, t, 1));
  return newBlock(sizesOf(c, counts), contents);
}
