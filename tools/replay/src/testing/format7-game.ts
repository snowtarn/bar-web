// A small game for tests of the encoder: frames as the recorder gives them, and a recording made of
// them in memory, as a player reads it.

import {
  DefFlags,
  EventRecord,
  EventType,
  FeatureFlags,
  FeatureRecord,
  ProjectileRecord,
  UnitDefRecord,
  UnitRecord,
} from "../../../../renderer/ts/scene/dist/interface.js";
import { LAYOUT_VERSION } from "../../../../renderer/ts/scene/dist/reader/layout.js";
import { layoutOf } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import type { TableChange } from "../../../../renderer/ts/stream/src/block/block-writer.ts";
import { MemorySource } from "../../../../renderer/ts/stream/src/fetch/source.ts";
import { baseHeights } from "../../../../renderer/ts/stream/src/format/base-heights.ts";
import {
  encodeHeightGrid,
  fullGrid,
  quantise,
} from "../../../../renderer/ts/stream/src/format/heights.ts";
import type { ColumnFile } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { SchemaWriter } from "../../../../renderer/ts/stream/src/format7/columns.ts";
import {
  type ChunkEntry,
  FORMAT_NAME,
  INDEX_VERSION,
  type Index,
  manifestOf,
} from "../../../../renderer/ts/stream/src/format7/index-file.ts";
import { FIXTURE } from "../../../../renderer/ts/stream/src/testing/recording.ts";
import { ChunkWriter } from "../encode/format7/chunk-writer.ts";
import { startFile } from "../encode/format7/start-columns.ts";
import type { Frame, SlotWrite } from "../encode/replay.ts";

export const FIRST = 100;
const TANK = 12;

/** A record of `bytes` with 32-bit floats and whole numbers at byte offsets. */
export function record(
  bytes: number,
  whole: Record<number, number>,
  floats: Record<number, number> = {},
): Uint32Array {
  const view = new DataView(new ArrayBuffer(bytes));
  for (const [at, v] of Object.entries(whole)) view.setUint32(Number(at), v, true);
  for (const [at, v] of Object.entries(floats)) view.setFloat32(Number(at), v, true);
  return new Uint32Array(view.buffer);
}

export interface TankPose {
  x: number;
  y?: number;
  turned?: number; // about the vertical, of a full turn
  flags?: number;
}

export function tank(
  id: number,
  { x, y: height = 10, turned = 0, flags = 0 }: TankPose,
): Uint32Array {
  const half = turned * Math.PI;
  const y = Math.round(Math.sin(half) * 32767) & 0xffff;
  const w = Math.round(Math.cos(half) * 32767) & 0xffff;
  return record(
    UnitRecord.bytes,
    {
      [UnitRecord.id]: id,
      [UnitRecord.unitDefId]: (TANK | (flags << 24)) >>> 0,
      [UnitRecord.orientation]: (y << 16) >>> 0,
      [UnitRecord.orientation + 4]: (w << 16) >>> 0,
      [UnitRecord.health]: 0xffffffff,
    },
    { [UnitRecord.x]: x, [UnitRecord.x + 4]: height, [UnitRecord.x + 8]: 16 },
  );
}

/** Pieces with a turn about the vertical each (65536 is a full one). */
export const turret = (id: number, ...turns: number[]) => ({
  id,
  entry: new Uint32Array(4),
  records: Uint32Array.from(turns.flatMap((turn) => [0, 0, turn & 0xffff, 0])),
});

export const shot = (slot: number, frame: number, x: number): SlotWrite => ({
  slot,
  words: record(
    ProjectileRecord.bytes,
    {
      [ProjectileRecord.sequence]: slot,
      [ProjectileRecord.frame]: frame,
      [ProjectileRecord.createdFrame]: frame,
      [ProjectileRecord.id]: 7,
      [ProjectileRecord.flags]: 1,
    },
    { [ProjectileRecord.position]: x },
  ),
});

export const noShot = (slot: number): SlotWrite => ({
  slot,
  words: new Uint32Array(ProjectileRecord.bytes / 4),
});

export const tree = (id: number, x: number, frame = 0): SlotWrite => ({
  slot: id,
  words: record(
    FeatureRecord.bytes,
    {
      [FeatureRecord.sequence]: id,
      [FeatureRecord.frame]: frame,
      [FeatureRecord.featureDefId]: (FeatureFlags.Live << 24) >>> 0,
    },
    { [FeatureRecord.position]: x },
  ),
});

export const noTree = (id: number, frame = 0): SlotWrite => ({
  slot: id,
  words: record(FeatureRecord.bytes, { [FeatureRecord.frame]: frame }),
});

/** A unit type's record in the interface's table. */
export function unitType(
  id: number,
  { height, name }: { height: number; name: string },
): Uint8Array {
  const words = record(
    UnitDefRecord.bytes,
    { [UnitDefRecord.id]: id, [UnitDefRecord.flags]: DefFlags.Present | DefFlags.ModelKnown },
    { [UnitDefRecord.height]: height },
  );
  const bytes = new Uint8Array(words.buffer);
  bytes.set(new TextEncoder().encode(name), UnitDefRecord.name);
  return bytes;
}

export const event = (frame: number, type: number, x: number, radius = 0): Uint32Array =>
  record(
    EventRecord.bytes,
    { [EventRecord.frame]: frame, [EventRecord.type]: type },
    { [EventRecord.position]: x, [EventRecord.radius]: radius },
  );

export const featureEvent = (frame: number, id: number, flags: number, x: number): Uint32Array =>
  record(
    EventRecord.bytes,
    {
      [EventRecord.frame]: frame,
      [EventRecord.type]: EventType.Feature,
      [EventRecord.unitId]: id,
      [EventRecord.team]: flags << 8,
    },
    { [EventRecord.position]: x },
  );

export interface Happening extends Partial<Omit<Frame, "units" | "events">> {
  units?: Uint32Array[];
  events?: Uint32Array[];
}

const joined = (records: Uint32Array[] = []) => Uint32Array.from(records.flatMap((r) => [...r]));

/** A frame in which nothing happens but what is given. */
export function frameOf(frame: number, { units, events, ...rest }: Happening = {}): Frame {
  return {
    frame,
    slotHeader: new Uint32Array(8),
    unitCount: units?.length ?? 0,
    units: joined(units),
    pieces: [],
    projectileHeader: new Uint32Array(8),
    projectiles: [],
    eventHeader: new Uint32Array(8),
    events: joined(events),
    featureHeader: null,
    features: [],
    tables: [],
    regions: [],
    view: { frame, teams: [] },
    details: { frame, units: [], gone: [] },
    terrain: [],
    defNames: [],
    ...rest,
  };
}

/** `count` frames from FIRST on, with what happens in each (`t` counts from 0). */
export const game = (count: number, happening: (t: number) => Happening): Frame[] =>
  Array.from({ length: count }, (_, t) => frameOf(FIRST + t, happening(t)));

interface Cut {
  chunkFrames: number;
  worldChunks?: number; // chunks that share a world file
  trees?: SlotWrite[]; // there from the start
  tableChanges?: TableChange[]; // of the whole game
  interfaceVersion?: number; // it was recorded through
  block?: Uint8Array; // the game before its first frame, of another than the small fixture
  windKnown?: boolean;
}

/** The frames as a recording's index and its other files, not packed. */
export function files7(
  frames: Frame[],
  {
    chunkFrames,
    worldChunks = 2,
    trees = [],
    tableChanges = [],
    interfaceVersion = LAYOUT_VERSION,
    windKnown = false,
    block = FIXTURE,
  }: Cut,
) {
  const schema = new SchemaWriter();
  const start = startFile(block, schema);
  const heights = baseHeights([{ offset: 0, bytes: block }]);
  if (!heights) throw new Error("the fixture has no heights");
  const known: TableChange[] = [];
  const writer = new ChunkWriter(schema, {
    features: new Map(trees.map((t) => [t.slot, t.words])),
    heights,
    maxUnits: layoutOf(block).maxUnits,
    allyTeams: 2,
    tableChanges: known,
    windKnown,
  });
  const files = new Map<string, Uint8Array>();
  const stored = (file: string, bytes: Uint8Array): ColumnFile => {
    files.set(file, bytes);
    return { file, bytes: bytes.length, unpacked: bytes.length, sha256: "" };
  };
  const worlds: ColumnFile[] = [];
  const chunks: ChunkEntry[] = [];
  for (let at = 0; at < frames.length; at += chunkFrames) {
    const firstFrame = FIRST + at;
    if (chunks.length % worldChunks === 0)
      worlds.push(stored(`worlds/${worlds.length}.bin`, writer.startWorld(firstFrame)));
    const own = frames.slice(at, at + chunkFrames);
    for (const f of own) {
      known.push(...tableChanges.filter((c) => c.frame === f.frame));
      writer.add(f);
    }
    const file = stored(`chunks/${chunks.length}.bin`, writer.finish());
    chunks.push({ ...file, firstFrame, frames: own.length, world: worlds.length - 1 });
  }
  const { heights: exact, width, height } = heights;
  const grid = fullGrid(quantise(new Float32Array(exact.buffer), width, height));
  const heightFile = stored("heights.bin", encodeHeightGrid(grid));
  const index: Index = {
    format: FORMAT_NAME,
    formatVersion: INDEX_VERSION,
    interfaceVersion,
    replay: { id: "", engineVersion: "", gameVersion: "", map: "" },
    frames: {
      first: FIRST,
      last: FIRST + frames.length - 1,
      count: frames.length,
      perSecond: 30,
    },
    chunkFrames,
    encoding: "identity",
    compressor: "none",
    allyTeams: 2,
    start: stored("start.bin", start),
    heights: { full: heightFile, coarse: heightFile },
    columns: schema.columns,
    worlds,
    chunks,
  };
  return { index, files };
}

/** The frames as a recording: not packed, its files in memory. */
export function recording7(frames: Frame[], cut: Cut): MemorySource {
  const { index, files } = files7(frames, cut);
  return new MemorySource(manifestOf(index), files);
}
