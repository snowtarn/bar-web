import assert from "node:assert/strict";
import { test } from "node:test";
import { lookAt, mat4, multiply, perspective } from "../math/mat4.ts";
import { FeatureCopy } from "../reader/feature-copies.ts";
import { FEATURE_RECORD_WORDS, FeatureWord } from "../reader/layout.ts";
import { packOrientation } from "../reader/orientation.ts";
import type { FeatureDefInfo } from "../reader/records.ts";
import {
  FEATURE_DRAW_DISTANCE,
  FeatureBatches,
  FeatureShape,
  LiveFeatures,
  shapeSizes,
  TREE_SHAPE,
} from "./feature-batches.ts";
import { DefShapes, INSTANCE_FLOATS, UNCUT } from "./unit-batches.ts";

interface Feature {
  id: number;
  def: number;
  z: number; // the camera looks from the origin along -z
  x?: number;
  team?: number;
  live?: boolean;
}

// A copy in which `features` were just written (and are listed as changed).
function copyOf(features: Feature[], capacity = 8): FeatureCopy {
  const copy = new FeatureCopy(capacity);
  const [xy, zw] = packOrientation([0, 0, 0, 1]);
  for (const f of features) {
    const w = f.id * FEATURE_RECORD_WORDS;
    const live = f.live === false ? 0 : 1;
    copy.words[w + FeatureWord.defTeamFlags] = (f.def | ((f.team ?? 0) << 16) | (live << 24)) >>> 0;
    copy.floats.set([f.x ?? 0, 0, f.z], w + FeatureWord.position);
    copy.words[w + FeatureWord.orientationXY] = xy;
    copy.words[w + FeatureWord.orientationZW] = zw;
    copy.changed[copy.changedCount++] = f.id;
  }
  return copy;
}

// 90 degrees, 200 pixels high: a radius-1 feature at distance d is 200 / d pixels across.
function view() {
  const projection = perspective(mat4(), Math.PI / 2, 1, 1, 10000);
  const camera = lookAt(
    mat4(),
    Float32Array.of(0, 0, 0),
    Float32Array.of(0, 0, -1),
    Float32Array.of(0, 1, 0),
  );
  return {
    viewProjection: multiply(mat4(), projection, camera),
    pixelsPerUnit: 100,
    markerPixels: 10,
  };
}

// Definition 1 has a model of radius 1; 2 is an engine tree; 3 has neither.
function shapes(radius = 1): DefShapes {
  const s = new DefShapes(4);
  s.set(1, [0, 0, 0], radius, true);
  s.set(2, [0, 0, 0], 1, false);
  s.set(3, [0, 0, 0], 1, false);
  return s;
}

const AS_SHAPE = Uint8Array.of(0, 0, 1, 0);
const POSES = { restBaseOf: (key: number) => key * 10 };

function built(features: Feature[], radius = 1): FeatureBatches {
  const copy = copyOf(features);
  const live = new LiveFeatures(8);
  live.update(copy);
  const b = new FeatureBatches(8, 4, 100);
  b.refresh(copy);
  b.build(live, shapes(radius), AS_SHAPE, view(), POSES);
  return b;
}

test("the live list adds new features and drops removed ones", () => {
  const live = new LiveFeatures(8);
  live.update(
    copyOf([
      { id: 2, def: 1, z: 0 },
      { id: 5, def: 1, z: 0 },
    ]),
  );
  live.update(
    copyOf([
      { id: 2, def: 1, z: 0, live: false },
      { id: 7, def: 1, z: 0 },
    ]),
  );
  assert.deepEqual([...live.ids.subarray(0, live.count)].sort(), [5, 7]);
});

test("features with a model are model instances, grouped by model key after the unit definitions", () => {
  const b = built([
    { id: 7, def: 1, z: -5, team: 3, x: 0.5 },
    { id: 1, def: 1, z: -6 },
  ]);
  assert.deepEqual([b.modelCount, b.otherCount, b.rangeCount], [2, 0, 1]);
  assert.deepEqual([...b.ranges.subarray(0, 3)], [101, 0, 2]);
  assert.deepEqual(
    [...b.models.subarray(0, INSTANCE_FLOATS)],
    [0.5, 0, -5, 3, 0, 0, 0, 1, 1, UNCUT, 1010, 7], // last: the feature's id
  );
});

test("engine trees are shapes; features with neither a model nor a shape are not drawn", () => {
  const b = built([
    { id: 0, def: 2, z: -5 },
    { id: 1, def: 3, z: -5 },
  ]);
  assert.deepEqual([b.modelCount, b.otherCount, b.culled], [0, 1, 1]);
  assert.equal(b.others[8], 2); // the definition, for the shape's size
});

test("features behind the camera or too small on screen are culled", () => {
  const b = built([
    { id: 0, def: 1, z: 5 },
    { id: 1, def: 1, z: -1000 }, // 0.2 pixels across
  ]);
  assert.deepEqual([b.modelCount, b.culled], [0, 2]);
});

test("features beyond the engine's draw distance are culled, nearer ones kept", () => {
  const big = 100; // still 3 pixels across at the distance
  const b = built(
    [
      { id: 0, def: 1, z: -(FEATURE_DRAW_DISTANCE - 1) },
      { id: 1, def: 1, z: -(FEATURE_DRAW_DISTANCE + 1) },
    ],
    big,
  );
  assert.deepEqual([b.modelCount, b.culled], [1, 1]);
});

test("a tree's shape is a cone of its own size; other features get their footprint", () => {
  const defs = [
    { tree: true, footprintX: 16, height: 0 },
    { tree: false, footprintX: 32, height: 12 },
  ] as FeatureDefInfo[];
  const sizes = shapeSizes(defs);
  assert.deepEqual(
    [...sizes.subarray(0, 4)],
    [TREE_SHAPE.radius, TREE_SHAPE.height, TREE_SHAPE.radius, FeatureShape.Tree],
  );
  assert.deepEqual([...sizes.subarray(4, 8)], [16, 12, 16, FeatureShape.Box]);
});

test("a click picks the drawn feature under it nearest the camera", () => {
  const features = [
    { id: 3, def: 1, z: -10 },
    { id: 5, def: 1, z: -20 },
    { id: 6, def: 1, z: -10, x: 5 },
  ];
  const copy = copyOf(features);
  const live = new LiveFeatures(8);
  live.update(copy);
  const b = new FeatureBatches(8, 4, 100);
  b.refresh(copy);
  const v = { ...view(), viewWidth: 200, viewHeight: 200 };
  b.build(live, shapes(), AS_SHAPE, v, POSES);
  assert.equal(b.pickAt(live, shapes(), v, 100, 100), 3);
  assert.equal(b.pickAt(live, shapes(), v, 2, 2), -1);
});

test("a feature a few pixels across is drawn without a shadow", () => {
  const casts = (z: number) => {
    const b = built([{ id: 1, def: 1, z }]);
    return [b.rangeCount, b.casting.rangeCount];
  };
  assert.deepEqual(casts(-10), [1, 1]); // 20 pixels
  assert.deepEqual(casts(-50), [1, 0]); // 4 pixels
});
