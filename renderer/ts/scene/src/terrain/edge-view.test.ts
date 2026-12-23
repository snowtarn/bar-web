import assert from "node:assert/strict";
import { test } from "node:test";
import type { Heightmap } from "../frame/frame-uniforms.ts";
import { lookAt, mat4, multiply, perspective } from "../math/mat4.ts";
import { bytesPerCall, NO_ALLOCATION } from "../testing/alloc-meter.ts";
import { EdgeView } from "./edge-view.ts";
import { COPY_VERTICES, copyOffset, EDGE_COPIES, SEAM_VERTICES } from "./map-edge.ts";
import { TerrainTiles } from "./terrain-tiles.ts";

const WIDE = 257; // vertices along x
const LONG = 129; // and along z
const MAP: Heightmap = {
  heights: new Float32Array(WIDE * LONG),
  width: WIDE,
  height: LONG,
  squareSize: 8,
};
const X = (WIDE - 1) * 8; // elmos
const Z = (LONG - 1) * 8;
const SIDES = [WIDE - 1, WIDE - 1, LONG - 1, LONG - 1]; // squares along the seam's sides
const NAMES = ["z = 0", "far z", "x = 0", "far x"];

type Point = [number, number, number];

function camera(eye: Point, target: Point): Float32Array {
  const up = Float32Array.of(0, 1, 0);
  const view = lookAt(mat4(), Float32Array.from(eye), Float32Array.from(target), up);
  return multiply(mat4(), perspective(mat4(), Math.PI / 4, 16 / 9, 1, 100_000), view);
}

function seen(eye: Point, target: Point, map = MAP): EdgeView {
  const view = new EdgeView(new TerrainTiles(map), map);
  view.choose(camera(eye, target));
  return view;
}

function draws(view: EdgeView, vertex: number): boolean {
  for (let i = 0; i < view.count; i++) {
    const first = view.first[i] as number;
    if (vertex >= first && vertex < first + (view.vertices[i] as number)) return true;
  }
  return false;
}

// The offsets of the copies drawn, and the seam's sides.
function drawn(view: EdgeView): { copies: string[]; seam: string[] } {
  const copies = Array.from({ length: EDGE_COPIES }, (_, k) => k)
    .filter((k) => draws(view, k * COPY_VERTICES))
    .map((k) => copyOffset(k).join());
  let at = EDGE_COPIES * COPY_VERTICES;
  const seam = NAMES.filter((_, side) => {
    const first = at;
    at += (SIDES[side] as number) * SEAM_VERTICES;
    return draws(view, first);
  });
  return { copies, seam };
}

test("nothing is drawn while no edge is in view", () => {
  assert.equal(seen([X / 2, 300, Z / 2 + 1], [X / 2, 0, Z / 2]).count, 0);
});

test("nor from a low camera over the middle of a large map, whose copies reach deep", () => {
  const heights = new Float32Array(1537 ** 2);
  const large: Heightmap = { heights, width: 1537, height: 1537, squareSize: 8 };
  assert.equal(seen([6144, 1175, 7076], [6144, 0, 6144], large).count, 0);
});

test("the whole surroundings in view are one range", () => {
  const view = seen([X / 2, 9000, Z / 2 + 1], [X / 2, 0, Z / 2]);
  const squares = SIDES.reduce((sum, side) => sum + side, 0);
  assert.equal(view.count, 1);
  assert.equal(view.first[0], 0);
  assert.equal(view.vertices[0], EDGE_COPIES * COPY_VERTICES + squares * SEAM_VERTICES);
});

test("a look down at one side draws its copy and its side of the seam", () => {
  const near: [Point, Point, string, string][] = [
    [[X / 2, 200, 1], [X / 2, 0, 0], "0,-1", "z = 0"],
    [[X / 2, 200, Z + 1], [X / 2, 0, Z], "0,1", "far z"],
    [[0, 200, Z / 2 + 1], [0, 0, Z / 2], "-1,0", "x = 0"],
    [[X, 200, Z / 2 + 1], [X, 0, Z / 2], "1,0", "far x"],
  ];
  for (const [eye, target, copy, side] of near)
    assert.deepEqual(drawn(seen(eye, target)), { copies: [copy], seam: [side] });
});

test("a look down at a corner draws the three copies and two sides that meet there", () => {
  assert.deepEqual(drawn(seen([X, 200, Z + 1], [X, 0, Z])), {
    copies: ["1,0", "0,1", "1,1"],
    seam: ["far z", "far x"],
  });
});

test("high ground at the edge is drawn where low ground would be out of view", () => {
  const over: [Point, Point] = [
    [X / 2, 1000, Z / 2],
    [X / 2, 1400, 0],
  ]; // looking up, over the edge
  assert.equal(seen(...over).count, 0);
  assert.ok(seen(...over, { ...MAP, heights: new Float32Array(WIDE * LONG).fill(1200) }).count > 0);
});

test("choosing the parts allocates nothing", () => {
  const view = new EdgeView(new TerrainTiles(MAP), MAP);
  const viewProjection = camera([X, 200, Z + 1], [X, 0, Z]);
  assert.ok(bytesPerCall(() => view.choose(viewProjection)) < NO_ALLOCATION);
});
