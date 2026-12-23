import assert from "node:assert/strict";
import { test } from "node:test";
import { FIXTURE, layout } from "../testing/recording.ts";
import type { TerrainPatch } from "../tracks/terrain-track.ts";
import { TerrainLogWord } from "./block-layout.ts";
import { TerrainWriter } from "./terrain-writer.ts";

const bits = (...xs: number[]) => new Uint32Array(Float32Array.from(xs).buffer);

// The fixture's block (a 3 x 2 heightmap, a terrain log of 4 records holding one) and its writer.
function block() {
  const u32 = new Uint32Array(FIXTURE.slice().buffer);
  const heights = new Float32Array(u32.buffer, layout.heightmap.offset, 6);
  const log = layout.terrain / 4;
  const record = (n: number) => {
    const at = log + 8 + n * 4;
    const [frame, first, last] = [u32[at], u32[at + 1], u32[at + 2]] as number[];
    return [frame, first & 0xffff, first >>> 16, last & 0xffff, last >>> 16];
  };
  return { u32, heights, log, record, writer: new TerrainWriter(u32, layout) };
}

const patch = (x1: number, z1: number, x2: number, z2: number, ...h: number[]): TerrainPatch => ({
  x1,
  z1,
  x2,
  z2,
  heights: bits(...h),
});

test("a frame's rectangles are written into the heightmap and logged after the log's last", () => {
  const b = block();
  b.writer.write({ frame: 12, patches: [patch(0, 1, 2, 1, 7, 8, 9)] });
  assert.deepEqual([...b.heights], [-10, 4, 20, 7, 8, 9]);
  assert.equal(b.u32[b.log + TerrainLogWord.written], 2);
  assert.equal(b.u32[b.log + TerrainLogWord.frame], 12);
  assert.equal((b.u32[b.log + TerrainLogWord.sequence] as number) % 2, 0);
  assert.deepEqual(b.record(1), [12, 0, 1, 2, 1]);
});

test("a frame without rectangles writes nothing", () => {
  const b = block();
  b.writer.write({ frame: 12, patches: [] });
  assert.equal(b.u32[b.log + TerrainLogWord.written], 1);
});

test("a seek puts the header's heights back where the ground changed and logs just that place", () => {
  const b = block();
  b.writer.write({ frame: 12, patches: [patch(2, 0, 2, 0, 99)] });
  b.writer.reset({ frame: 30, patches: [] });
  assert.deepEqual([...b.heights], [-10, 4, 20, 30, 24, 50]);
  assert.equal(b.u32[b.log + TerrainLogWord.written], 3);
  assert.deepEqual(b.record(2), [30, 2, 0, 2, 0]);
});

test("a seek writes the ground at its target", () => {
  const b = block();
  b.writer.reset({ frame: 30, patches: [patch(0, 0, 2, 1, 1, 2, 3, 4, 5, 6)] });
  assert.deepEqual([...b.heights], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(b.record(1), [30, 0, 0, 2, 1]);
});

test("a seek logs nothing where the ground at its target is the one it had", () => {
  const b = block();
  const ground = [patch(0, 0, 2, 1, -10, 4, 99, 30, 24, 50)];
  b.writer.write({ frame: 12, patches: [patch(2, 0, 2, 0, 99)] });
  b.writer.reset({ frame: 30, patches: ground });
  assert.deepEqual([...b.heights], [-10, 4, 99, 30, 24, 50]);
  assert.equal(b.u32[b.log + TerrainLogWord.written], 2);
});

test("a seek to unchanged ground from unchanged ground logs nothing", () => {
  const b = block();
  b.writer.reset({ frame: 30, patches: [] });
  assert.equal(b.u32[b.log + TerrainLogWord.written], 1);
});

test("other base heights are written with the ground over them, and the whole map is logged", () => {
  const b = block();
  b.writer.rebase(bits(1, 2, 3, 4, 5, 6), { frame: 40, patches: [patch(1, 0, 1, 1, -5, -5)] });
  assert.deepEqual([...b.heights], [1, -5, 3, 4, -5, 6]);
  assert.equal(b.u32[b.log + TerrainLogWord.frame], 40);
  assert.deepEqual(b.record(1), [40, 0, 0, 2, 1]);
});

test("a seek after other base heights puts those back", () => {
  const b = block();
  b.writer.rebase(bits(1, 2, 3, 4, 5, 6), { frame: 40, patches: [patch(1, 0, 1, 1, -5, -5)] });
  b.writer.reset({ frame: 50, patches: [] });
  assert.deepEqual([...b.heights], [1, 2, 3, 4, 5, 6]);
});
