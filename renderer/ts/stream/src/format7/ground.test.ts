import assert from "node:assert/strict";
import { test } from "node:test";
import { columnWriter, groundChunks } from "../testing/columns.ts";
import {
  TERRAIN_STEPS,
  type TerrainBase,
  type TerrainPatch,
  type TerrainReader,
} from "../tracks/terrain-track.ts";
import { ColumnReader, SchemaWriter } from "./columns.ts";
import { groundReader } from "./ground.ts";

const [WIDTH, HEIGHT] = [70, 40]; // three tiles across, two down, the last ones cut

// A map sloping along x.
const hills = Float32Array.from({ length: WIDTH * HEIGHT }, (_, i) => (i % WIDTH) * 1.5);
const BASE: TerrainBase = { heights: new Uint32Array(hills.buffer), width: WIDTH, height: HEIGHT };

/** A rectangle whose heights are lowered by `depth` from the map's. */
function crater(x1: number, z1: number, x2: number, z2: number, depth: number): TerrainPatch {
  const heights: number[] = [];
  for (let z = z1; z <= z2; z++)
    for (let x = x1; x <= x2; x++) heights.push((hills[z * WIDTH + x] as number) - depth);
  return { x1, z1, x2, z2, heights: new Uint32Array(Float32Array.from(heights).buffer) };
}

const heightsOf = (p?: TerrainPatch) => new Float32Array(Uint32Array.from(p?.heights ?? []).buffer);
const corners = ({ state }: TerrainReader) => state.tiles(0).patches.map(({ x1, z1 }) => [x1, z1]);

/** The ground of chunks of 10 frames in which these rectangles are rewritten, by frame. */
const chunks = (rewritten: Record<number, TerrainPatch[]>, count = 1) =>
  groundChunks(BASE, 10, count, (frame) => rewritten[frame] ?? []);

test("each frame has the rectangles rewritten in it, in their order", () => {
  const rewritten = {
    5: [crater(3, 4, 6, 5, 1.25)],
    9: [crater(60, 30, 69, 39, 0.5), crater(0, 0, 0, 0, 7)],
  };
  const reader = chunks(rewritten)(0);
  const read = Array.from({ length: 10 }, () => reader.next()).filter((f) => f.patches.length > 0);
  assert.deepEqual(
    read,
    Object.entries(rewritten).map(([frame, patches]) => ({ frame: Number(frame), patches })),
  );
});

test("heights are given in 1/TERRAIN_STEPS elmo", () => {
  const reader = chunks({ 0: [crater(1, 1, 1, 1, 0.01)] })(0);
  const [height] = heightsOf(reader.next().patches[0]);
  assert.equal(height, Math.round((1.5 - 0.01) * TERRAIN_STEPS) / TERRAIN_STEPS);
});

test("a later chunk starts with the tiles that differ from the map, with their heights", () => {
  const start = chunks({ 3: [crater(33, 2, 34, 2, 4)] }, 2)(1).state.tiles(9);
  assert.deepEqual(
    start.patches.map(({ x1, z1, x2, z2 }) => [x1, z1, x2, z2]),
    [[32, 0, 63, 31]],
  );
  const tile = heightsOf(start.patches[0]);
  assert.equal(tile[2 * 32 + 1], 33 * 1.5 - 4); // (33, 2)
  assert.equal(tile[0], 32 * 1.5); // (32, 0): unchanged
});

test("the reader's state is the ground after the frames it read", () => {
  const reader = chunks({ 1: [crater(10, 10, 11, 11, 2)] })(0);
  reader.next();
  assert.deepEqual(corners(reader), []);
  reader.next();
  assert.deepEqual(corners(reader), [[0, 0]]);
});

/** A chunk's first frame with a rectangle from (1, 1) and two heights for it. */
function digs(width: number, depth: number) {
  const schema = new SchemaWriter();
  const c = columnWriter(schema);
  const dig = { frame: [0], x: [1], z: [1], width: [width], depth: [depth], height: [5, 6] };
  for (const [name, values] of Object.entries(dig)) c.put(`dig.${name}`, values);
  const world = new ColumnReader([], new Uint8Array(0));
  return groundReader(world, new ColumnReader(schema.columns, c.finish()), BASE, 0, 1).next();
}

test("a rectangle outside the map or without its heights is refused", () => {
  assert.equal(digs(2, 1).patches.length, 1);
  assert.throws(() => digs(WIDTH, 1), /on a map of 70 x 40/);
  assert.throws(() => digs(0xffffffff, 2), /on a map of/);
  assert.throws(() => digs(0, 1), /on a map of/);
  assert.throws(() => digs(3, 1), /heights end/);
});
