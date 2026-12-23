// A small recording for tests, made in memory: two units moving 1 elmo a frame along x, one of
// them seen by the other side and with details, on the map of the renderer's committed fixture
// block, with (optionally) events, sounds and changes of the ground.
import { readFileSync } from "node:fs";
import { EventRecord } from "../../../scene/dist/interface.js";
import { LAYOUT_VERSION } from "../../../scene/dist/reader/layout.js";
import { layoutOf } from "../block/block-layout.ts";
import { MemorySource } from "../fetch/source.ts";
import { LEAD_IN_FRAMES } from "../format/frame.ts";
import { coarseGrid, encodeHeightGrid, fullGrid, heightsOf, quantise } from "../format/heights.ts";
import type { ColumnFile, Manifest } from "../format/manifest.ts";
import { type ColumnWriter, SchemaWriter } from "../format7/columns.ts";
import { DETAIL_FIELDS } from "../format7/details.ts";
import { type ChunkEntry, FORMAT_NAME, INDEX_VERSION, manifestOf } from "../format7/index-file.ts";
import { agesAndFrames, type Table, writeRecords } from "../format7/records.ts";
import { SeriesWriter } from "../format7/series.ts";
import { SIZES } from "../format7/start.ts";
import { EVENT, RECENT, SOUND } from "../format7/tables.ts";
import { putTexts } from "../format7/texts.ts";
import { MOVE } from "../format7/units.ts";
import { columnWriter, GroundWriter, type Rectangles } from "./columns.ts";

// The renderer's committed fixture (a block with 4 unit ids), without what a recording does not
// carry: the requests and the answers of the view and details.
export const FIXTURE = withoutAnswers(
  new Uint8Array(
    readFileSync(
      new URL("../../../../../tests/fixtures/render-interface/v13-block.bin", import.meta.url),
    ),
  ),
);
export const layout = layoutOf(FIXTURE);

function withoutAnswers(block: Uint8Array): Uint8Array {
  const l = layoutOf(block);
  const u32 = new Uint32Array(block.buffer, block.byteOffset);
  const status = l.view / 4;
  block.fill(0, l.viewRequest, l.viewRequest + 32);
  block.fill(0, l.detailsRequest, l.detailsRequest + 32);
  block.fill(0, l.details, l.details + 4096);
  u32[status] = 0;
  u32[status + 1] = -1 >>> 0;
  for (const part of [4, 6, 10]) {
    const at = (l.view + (u32[status + part] as number)) / 4;
    u32.set([0, -1 >>> 0, -1 >>> 0, 0], at);
  }
  return block;
}

const MAP = layout.heightmap;

// The fixture's heightmap (3 x 2 vertices), quantised as in its height files.
const QUANTISED = quantise(
  new Float32Array(FIXTURE.slice(MAP.offset, MAP.offset + MAP.width * MAP.height * 4).buffer),
  MAP.width,
  MAP.height,
);
const FULL_GRID = fullGrid(QUANTISED);
export const COARSE_GRID = coarseGrid(QUANTISED);
/** The map's heights as its full height file has them. */
export const HEIGHTS = heightsOf(QUANTISED);

export const FIRST = 100;
const UNITS = [1, 3];
const PAWN = 12; // their type

/** The events published with frame n (12 words each). */
type EventsOf = (n: number) => Uint32Array;
const NONE: EventsOf = () => new Uint32Array(0);

interface Happening {
  events?: EventsOf;
  sounds?: EventsOf;
  terrain?: Rectangles; // the heightmap's rectangles rewritten in frame n
  coarseHeights?: boolean; // the coarse height file has only its samples (or else every height)
}

interface Span {
  firstFrame: number;
  frames: number;
}

const framesOf = ({ firstFrame, frames }: Span) =>
  Array.from({ length: frames }, (_, t) => firstFrame + t);

function putStart(c: ColumnWriter): void {
  c.put(SIZES.units, [layout.maxUnits]);
  c.put(SIZES.mapWidth, [MAP.width]);
  c.put(SIZES.mapDepth, [MAP.height]);
  c.put(SIZES.sightWidth, [2]);
  c.put(SIZES.sightDepth, [2]);
  c.put("unitType.id", [PAWN]);
}

// Unit `id` is at x = id + the frames since FIRST.
function putUnits(c: ColumnWriter, { firstFrame, frames }: Span): void {
  const each = (value: number) => UNITS.map(() => value);
  c.put("unit.id", UNITS);
  c.put("unit.type", each(PAWN));
  c.put(
    "unit.x",
    UNITS.map((id) => id + firstFrame - FIRST),
  );
  c.put("unit.y", each(10));
  c.put("unit.z", each(16));
  c.put("unit.health", each(1));
  c.put("unit.built", each(1));
  const move = new SeriesWriter(MOVE);
  for (const _ of UNITS) {
    move.row();
    for (let t = 1; t < frames; t++) move.change(t, 1, [t === 1 ? 1 : 0]); // by the same amount
  }
  move.finish(c, "unit.move");
}

/** The events of these frames in a table, each frame counted from `firstFrame`. */
function putEvents(c: ColumnWriter, table: Table, frames: number[], events: EventsOf): number[] {
  const all = frames.map((n) => ({ n, words: events(n).slice() }));
  const size = EventRecord.bytes / 4;
  const written = all.flatMap(({ n, words }) => Array(words.length / size).fill(n)) as number[];
  const records = Uint32Array.from(all.flatMap(({ words }) => [...words]));
  const from = table === RECENT ? () => (frames.at(-1) as number) + 1 : (i: number) => written[i];
  agesAndFrames(records, size, EventRecord.frame, from as (row: number) => number);
  if (written.length > 0) writeRecords(c, table, records);
  return written;
}

function putFramedEvents(c: ColumnWriter, table: Table, span: Span, events: EventsOf): void {
  const written = putEvents(c, table, framesOf(span), events);
  c.put(
    `${table.name}.frame`,
    written.map((n) => n - span.firstFrame),
  );
}

const framesBefore = (firstFrame: number) =>
  framesOf({ firstFrame: firstFrame - LEAD_IN_FRAMES, frames: LEAD_IN_FRAMES });

// In the view's and the details' columns, 0 is the state at the chunk's start and frames count from 1.
const slotOf = (frame: number, { firstFrame }: Span) => Math.max(0, frame - firstFrame + 1);

// Unit 3 is seen by side 1 from the recording's 3rd frame on.
function putView(c: ColumnWriter, span: Span): void {
  const slot = slotOf(FIRST + 2, span);
  if (slot > span.frames) return;
  c.put("seen.frame", [slot]);
  c.put("seen.team", [1]);
  c.put("seen.unit", [3]);
  c.put("seen.flags", [1]);
}

// Unit 3's details change every 10 frames: its health is 50 and then 40, its experience the tens
// of frames since FIRST.
function detailsAt(frame: number): { health: number; experience: number } {
  const experience = Math.floor((frame - FIRST) / 10);
  return { health: experience === 0 ? 50 : 40, experience };
}

function putDetails(c: ColumnWriter, span: Span): void {
  const made = slotOf(FIRST, span);
  const first = detailsAt(span.firstFrame - 1 + made);
  c.put("detail.unit", [3]);
  c.put("detail.made", [made]);
  c.put("detail.status", [1]);
  c.put("detail.type", [PAWN]);
  c.putFloats("detail.health", Float32Array.of(first.health));
  c.putFloats("detail.experience", Float32Array.of(first.experience));
  const names = DETAIL_FIELDS.map((f) => f.name);
  const now = new SeriesWriter(names);
  now.row();
  for (const frame of framesOf(span))
    if (frame > FIRST && (frame - FIRST) % 10 === 0) {
      const { health, experience } = detailsAt(frame);
      const values = names.map((name) => ({ health, experience })[name] ?? 0);
      const fields = (1 << names.indexOf("health")) | (1 << names.indexOf("experience"));
      now.change(slotOf(frame, span), fields, values);
    }
  now.finish(c, "detail.now", (name, values) => c.putFloats(name, Float32Array.from(values)));
  c.put("type.id", [PAWN]);
  putTexts(c, "type.name", [new TextEncoder().encode("Pawn")]);
}

/** Files in memory, stored as they are. */
class Files {
  readonly all = new Map<string, Uint8Array>();

  add(file: string, bytes: Uint8Array): ColumnFile {
    this.all.set(file, bytes);
    return { file, bytes: bytes.length, unpacked: bytes.length, sha256: "" };
  }
}

/** A recording of `count` frames from FIRST on in chunks of `chunkFrames`. */
export function recording(
  count: number,
  chunkFrames: number,
  { events = NONE, sounds = NONE, terrain = () => [], coarseHeights = false }: Happening = {},
): MemorySource {
  const files = new Files();
  const schema = new SchemaWriter();
  const ground = new GroundWriter({
    heights: new Uint32Array(HEIGHTS.slice().buffer),
    width: MAP.width,
    height: MAP.height,
  });

  const chunk = (firstFrame: number): ChunkEntry => {
    const span = { firstFrame, frames: Math.min(chunkFrames, FIRST + count - firstFrame) };
    const c = columnWriter(schema);
    putUnits(c, span);
    putEvents(c, RECENT, framesBefore(firstFrame), (n) => (n < FIRST ? NONE(n) : events(n)));
    putFramedEvents(c, EVENT, span, events);
    putFramedEvents(c, SOUND, span, sounds);
    ground.put(c, firstFrame, span.frames, terrain);
    putView(c, span);
    putDetails(c, span);
    return { ...files.add(`chunks/${firstFrame}.bin`, c.finish()), ...span, world: 0 };
  };

  const start = columnWriter(schema);
  putStart(start);
  const chunks = Array.from({ length: Math.ceil(count / chunkFrames) }, (_, k) =>
    chunk(FIRST + k * chunkFrames),
  );
  const coarse = coarseHeights ? COARSE_GRID : FULL_GRID;
  const manifest: Manifest = manifestOf({
    format: FORMAT_NAME,
    formatVersion: INDEX_VERSION,
    interfaceVersion: LAYOUT_VERSION,
    replay: { id: "", fileName: "", sha256: "", engineVersion: "", gameVersion: "", map: "" },
    frames: { first: FIRST, last: FIRST + count - 1, count, perSecond: 30 },
    chunkFrames,
    encoding: "identity",
    compressor: "none",
    allyTeams: 2,
    start: files.add("start.bin", start.finish()),
    heights: {
      full: files.add("heights.bin", encodeHeightGrid(FULL_GRID)),
      coarse: files.add("heights-coarse.bin", encodeHeightGrid(coarse)),
    },
    columns: schema.columns,
    worlds: [files.add("worlds/0.bin", new Uint8Array(0))],
    chunks,
  });
  return new MemorySource(manifest, files.all);
}
