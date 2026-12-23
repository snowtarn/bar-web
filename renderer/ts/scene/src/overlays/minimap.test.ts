import assert from "node:assert/strict";
import { test } from "node:test";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { mat4 } from "../math/mat4.ts";
import { DefShapes } from "../units/unit-batches.ts";
import { FULL_VIEW, Seen, type Visibility } from "../units/unit-visibility.ts";
import {
  DOT_FLOATS,
  DotKind,
  type DotSource,
  dotsInterval,
  M,
  Minimap,
  type MinimapUnits,
} from "./minimap.ts";

const CANVAS = { width: 800, height: 600, pixelRatio: 2 };

interface Unit {
  x: number;
  z: number;
  def?: number;
  team?: number;
  fromX?: number; // where it was in the previous frame (default x)
}

function source(units: Unit[]): DotSource {
  const previous = new Float32Array(units.length * 4);
  const current = new Float32Array(units.length * 4);
  units.forEach((u, id) => {
    previous.set([u.fromX ?? u.x, 0, u.z, 0], id * 4);
    current.set([u.x, 0, u.z, 0], id * 4);
  });
  return {
    count: units.length,
    ids: Uint32Array.from(units.map((_, id) => id)),
    team: Uint8Array.from(units.map((u) => u.team ?? 0)),
    def: Uint16Array.from(units.map((u) => u.def ?? 1)),
    previous,
    current,
  };
}

function inputs(units: Unit[], options: Partial<MinimapUnits> = {}): MinimapUnits {
  return {
    mirror: source(units),
    alpha: 1,
    visibility: FULL_VIEW,
    shapes: new DefShapes(4),
    sizes: new Float32Array(16),
    selected: () => false,
    ...options,
  };
}

function built(units: MinimapUnits, place = { x: 10, y: 20, width: 140, height: 100 }): Minimap {
  const minimap = new Minimap(8, 7000, 5000);
  minimap.place = place;
  minimap.build(CANVAS, units, new OrbitCamera().viewProjection(mat4(), 4 / 3), 0);
  return minimap;
}

const dot = (m: Minimap, i: number) =>
  Array.from(m.dots.subarray(i * DOT_FLOATS, (i + 1) * DOT_FLOATS));

test("an unplaced minimap is not drawn", () => {
  const minimap = new Minimap(8, 7000, 5000);
  minimap.build(CANVAS, inputs([]), mat4(), 0);
  assert.equal(minimap.visible, false);
  assert.equal(minimap.frames, 0);
});

test("the rectangle is in pixels and clipped to the canvas", () => {
  const minimap = built(inputs([]), { x: -5, y: 250, width: 140, height: 100 });
  assert.deepEqual(Array.from(minimap.uniforms.subarray(M.rect, M.rect + 4)), [-10, 500, 280, 200]);
  assert.deepEqual(Array.from(minimap.scissor), [0, 500, 270, 100]);
  assert.equal(minimap.uniforms[M.map + 2], 2);
  assert.equal(minimap.frames, 1);
});

test("a minimap placed off the canvas is not drawn", () => {
  assert.equal(built(inputs([]), { x: 500, y: 0, width: 100, height: 100 }).visible, false);
});

test("each unit is a dot where it is drawn, sized by its model or box", () => {
  const shapes = new DefShapes(4);
  shapes.set(1, [0, 10, 0], 40, true);
  const sizes = new Float32Array(16);
  sizes.set([12, 20, 30, 0], 2 * 4);
  const units = [
    { x: 100, z: 200, team: 3, fromX: 50 },
    { x: 300, z: 400, def: 2 },
    { x: 500, z: 600, def: 3 },
  ];
  const minimap = built(inputs(units, { alpha: 0.5, shapes, sizes }));
  assert.equal(minimap.count, 3);
  assert.deepEqual(dot(minimap, 0), [75, 200, 40, 3]);
  assert.deepEqual(dot(minimap, 1), [300, 400, 30, 0]);
  assert.deepEqual(dot(minimap, 2), [500, 600, 16, 0], "no size known yet");
});

test("the view decides which units are dots and how", () => {
  const modes = [Seen.Visible, Seen.Hidden, Seen.Radar, Seen.Ghost];
  const visibility: Visibility = {
    modeOf: (id) => modes[id] as number,
    radarError: (_id, out, at) => {
      out.set([7, 0, -3], at);
      return true;
    },
    knowsType: () => true,
    owns: () => false,
  };
  const units = modes.map((_, i) => ({ x: 100 * i, z: 10, team: 1 }));
  const minimap = built(inputs(units, { visibility, selected: (id) => id === 0 }));
  assert.equal(minimap.count, 3);
  assert.equal(dot(minimap, 0)[3], 1 + 256 * DotKind.Selected);
  assert.deepEqual(
    dot(minimap, 1).slice(0, 2),
    [207, 7],
    "a radar contact where its radar puts it",
  );
  assert.equal(dot(minimap, 1)[3], 1 + 256 * DotKind.Radar);
  assert.equal(dot(minimap, 2)[3], 1 + 256 * DotKind.Ghost);
});

test("the camera's outline is in the uniforms", () => {
  const minimap = built(inputs([]));
  const corners = Array.from(minimap.uniforms.subarray(M.corners, M.corners + 8));
  assert.ok(corners.every(Number.isFinite));
  assert.ok(corners.some((v) => v !== 0));
});

test("a rate is an interval between writes of the dots; none is every frame", () => {
  assert.equal(dotsInterval(5), 200);
  assert.equal(dotsInterval(0), 0);
  assert.equal(dotsInterval(Number.POSITIVE_INFINITY), 0);
});

// A minimap built at these times (ms), its dots due every `interval` ms, with one unit moving right.
function builtAt(times: number[], interval: number): { minimap: Minimap; xs: number[] } {
  const minimap = new Minimap(8, 7000, 5000);
  minimap.place = { x: 10, y: 20, width: 140, height: 100 };
  minimap.dotsInterval = interval;
  const xs: number[] = [];
  for (const [i, now] of times.entries()) {
    minimap.build(CANVAS, inputs([{ x: 100 + i, z: 50 }]), mat4(), 0, now);
    xs.push(dot(minimap, 0)[0] as number);
  }
  return { minimap, xs };
}

test("with an interval, the dots are written again only when it has passed", () => {
  const { minimap, xs } = builtAt([0, 50, 150, 200, 260], 200);
  assert.deepEqual(xs, [100, 100, 100, 103, 103]);
  assert.equal(minimap.dotsVersion, 2);
});

test("without an interval, the dots are written every frame", () => {
  const { minimap, xs } = builtAt([0, 16, 33], 0);
  assert.deepEqual(xs, [100, 101, 102]);
  assert.equal(minimap.dotsVersion, 3);
});

test("the camera's outline follows every frame, dots due or not", () => {
  const minimap = new Minimap(8, 7000, 5000);
  minimap.place = { x: 10, y: 20, width: 140, height: 100 };
  minimap.dotsInterval = 1000;
  const corners = () => Array.from(minimap.uniforms.subarray(M.corners, M.corners + 8));
  const camera = new OrbitCamera();
  minimap.build(CANVAS, inputs([]), camera.viewProjection(mat4(), 4 / 3), 0, 0);
  const before = corners();
  camera.target[0] = (camera.target[0] as number) + 500;
  minimap.build(CANVAS, inputs([]), camera.viewProjection(mat4(), 4 / 3), 0, 10);
  assert.notDeepEqual(corners(), before);
});
