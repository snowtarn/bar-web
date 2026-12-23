// The terrain track and the block's writer together, on a map of several tiles: a seek gives the
// ground of playing up to its target, and logs every place it changed.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  encodeTerrainChunk,
  type TerrainFrame,
  type TerrainPatch,
  TerrainState,
  terrainChunkReader,
} from "../tracks/terrain-track.ts";
import { type Layout, TERRAIN_LOG_HEADER_BYTES, TerrainLogWord } from "./block-layout.ts";
import { TerrainWriter } from "./terrain-writer.ts";

const WIDTH = 70; // three tiles across, two down, the last ones cut
const HEIGHT = 40;
const VERTICES = WIDTH * HEIGHT;
const RECORDS = 256;
const CHUNK = 10;
const CHUNKS = 3;
const SLOPE = 1.37; // no whole number of a quantised file's steps

const hills = Float32Array.from({ length: VERTICES }, (_, i) => (i % WIDTH) * SLOPE);
const base = { heights: new Uint32Array(hills.buffer), width: WIDTH, height: HEIGHT };

// A pit in every second frame, across tiles, each fifth one filled with the base's heights again.
function pits(frame: number): TerrainPatch[] {
  if (frame % 2 === 1) return [];
  const [x1, z1] = [(frame * 13) % 60, (frame * 7) % 32];
  const [x2, z2] = [x1 + 9, z1 + 7];
  const heights: number[] = [];
  for (let z = z1; z <= z2; z++)
    for (let x = x1; x <= x2; x++) heights.push(x * SLOPE - (frame % 5 === 0 ? 0 : frame));
  return [{ x1, z1, x2, z2, heights: new Uint32Array(Float32Array.from(heights).buffer) }];
}

// The chunks' files, read again from their start at every call.
function chunks(quantised: boolean) {
  const state = new TerrainState(base, quantised);
  const files = Array.from({ length: CHUNKS }, (_, c) => {
    const frames = Array.from({ length: CHUNK }, (_, i) => c * CHUNK + i);
    const changes = frames.map((frame) => ({ frame, patches: pits(frame) }));
    return encodeTerrainChunk(state, c * CHUNK, CHUNK, changes, quantised) as Uint8Array;
  });
  return (chunk: number) => terrainChunkReader(files[chunk] as Uint8Array, base);
}

type Chunks = ReturnType<typeof chunks>;

// A block with nothing but the heightmap and the terrain log, its writer, and a renderer's copy.
function block() {
  const log = VERTICES;
  const u32 = new Uint32Array(log + TERRAIN_LOG_HEADER_BYTES / 4 + RECORDS * 4);
  u32.set(base.heights);
  u32[log + TerrainLogWord.capacity] = RECORDS;
  u32[log + TerrainLogWord.recordsOffset] = TERRAIN_LOG_HEADER_BYTES;
  const layout = { heightmap: { offset: 0, width: WIDTH, height: HEIGHT }, terrain: log * 4 };
  const heights = u32.subarray(0, VERTICES);
  return { u32, log, heights, writer: new TerrainWriter(u32, layout as Layout) };
}

type Block = ReturnType<typeof block>;

// Copies what was logged since `read` records into `copy`, as a renderer does.
function follow(b: Block, copy: Uint32Array, read: number): void {
  const records = b.log + TERRAIN_LOG_HEADER_BYTES / 4;
  for (let n = read; n < (b.u32[b.log + TerrainLogWord.written] as number); n++) {
    const [first, last] = b.u32.subarray(records + n * 4 + 1, records + n * 4 + 3);
    const [x1, x2] = [(first as number) & 0xffff, (last as number) & 0xffff];
    for (let z = (first as number) >>> 16; z <= (last as number) >>> 16; z++)
      copy.set(b.heights.subarray(z * WIDTH + x1, z * WIDTH + x2 + 1), z * WIDTH + x1);
  }
}

// The heights after each frame, played from the first one on.
function groundsPlayed(open: Chunks): Uint32Array[] {
  const b = block();
  return Array.from({ length: CHUNKS }, (_, c) => open(c)).flatMap((reader) =>
    Array.from({ length: CHUNK }, () => {
      b.writer.write(reader.next());
      return b.heights.slice();
    }),
  );
}

function groundAt(open: Chunks, frame: number): TerrainFrame {
  const reader = open(Math.floor(frame / CHUNK));
  for (let i = 0; i <= frame % CHUNK; i++) reader.next();
  return reader.state.tiles(frame);
}

for (const quantised of [false, true])
  test(`any seek gives the ground of playing up to it (${quantised ? "quantised" : "lossless"})`, () => {
    const open = chunks(quantised);
    const played = groundsPlayed(open);
    const b = block();
    const copy = b.heights.slice();
    for (const target of [17, 4, 29, 28, 0, 12, 13, 29, 9, 10, 1]) {
      const read = b.u32[b.log + TerrainLogWord.written] as number;
      b.writer.reset(groundAt(open, target));
      follow(b, copy, read);
      assert.deepEqual(b.heights, played[target], `the block at ${target}`);
      assert.deepEqual(copy, played[target], `the renderer's copy at ${target}`);
    }
  });
