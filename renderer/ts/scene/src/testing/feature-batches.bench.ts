// How long the renderer's feature work takes for a map with the engine's
// maximum of features (32,000), on the CPU: reading every slot of the table
// (the first read, or after lost events), keeping the live list, and
// rebuilding the instances (done when the features or the camera change).
// Run: node src/testing/feature-batches.bench.ts

import { lookAt, mat4, multiply, perspective } from "../math/mat4.ts";
import { FeatureCopy } from "../reader/feature-copies.ts";
import { FEATURE_RECORD_WORDS, FeatureWord } from "../reader/layout.ts";
import { packOrientation } from "../reader/orientation.ts";
import { FeatureBatches, LiveFeatures } from "../units/feature-batches.ts";
import { DefShapes } from "../units/unit-batches.ts";

const FEATURES = 32000;
const DEFS = 40;
const MAP = 12288; // world units across (a 1536-square map)
const RUNS = 50;

function filledCopy(): FeatureCopy {
  const copy = new FeatureCopy(FEATURES);
  const [xy, zw] = packOrientation([0, 0, 0, 1]);
  for (let id = 0; id < FEATURES; id++) {
    const w = id * FEATURE_RECORD_WORDS;
    copy.words[w + FeatureWord.defTeamFlags] = (1 + (id % (DEFS - 1))) | (3 << 16) | (1 << 24);
    copy.floats.set([(id * 7919) % MAP, 0, (id * 104729) % MAP], w + FeatureWord.position);
    copy.words[w + FeatureWord.orientationXY] = xy;
    copy.words[w + FeatureWord.orientationZW] = zw;
    copy.changed[id] = id;
  }
  copy.changedCount = FEATURES;
  return copy;
}

function overview() {
  const projection = perspective(mat4(), 0.8, 16 / 9, 10, 40000);
  const eye = Float32Array.of(MAP / 2, MAP, MAP * 1.2);
  const camera = lookAt(
    mat4(),
    eye,
    Float32Array.of(MAP / 2, 0, MAP / 2),
    Float32Array.of(0, 1, 0),
  );
  return {
    viewProjection: multiply(mat4(), projection, camera),
    pixelsPerUnit: 1300,
    markerPixels: 12,
  };
}

function time(fn: () => void): number {
  const started = performance.now();
  for (let i = 0; i < RUNS; i++) fn();
  return (performance.now() - started) / RUNS;
}

const copy = filledCopy();
const liveMs = time(() => new LiveFeatures(FEATURES).update(copy));
const live = new LiveFeatures(FEATURES);
live.update(copy);
const shapes = new DefShapes(DEFS);
for (let def = 1; def < DEFS; def++) shapes.set(def, [0, 10, 0], 14, true, 0, 20);
const batches = new FeatureBatches(FEATURES, DEFS, 600);
const refreshMs = time(() => batches.refresh(copy));
const view = overview();
const poses = { restBaseOf: () => 0 };
const buildMs = time(() => batches.build(live, shapes, new Uint8Array(DEFS), view, poses));
console.log(
  JSON.stringify({
    features: FEATURES,
    liveListMs: liveMs,
    refreshAllMs: refreshMs,
    buildMs,
    drawnAsModels: batches.modelCount,
    culled: batches.culled,
    definitions: batches.rangeCount,
  }),
);
