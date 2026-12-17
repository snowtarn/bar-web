// What building the minimap's dots costs in JavaScript per frame, for
// 4,000 units (node src/testing/minimap.bench.ts).
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { mat4 } from "../math/mat4.ts";
import { Minimap } from "../overlays/minimap.ts";
import { DefShapes } from "../units/unit-batches.ts";
import { FULL_VIEW } from "../units/unit-visibility.ts";

const UNITS = 4000;
const FRAMES = 2000;
const mirror = {
  count: UNITS,
  ids: Uint32Array.from({ length: UNITS }, (_, i) => i),
  team: Uint8Array.from({ length: UNITS }, (_, i) => i % 16),
  def: Uint16Array.from({ length: UNITS }, (_, i) => 1 + (i % 50)),
  previous: Float32Array.from({ length: UNITS * 4 }, (_, i) => (i * 37) % 12000),
  current: Float32Array.from({ length: UNITS * 4 }, (_, i) => (i * 37 + 3) % 12000),
};
const shapes = new DefShapes(64);
for (let d = 1; d < 64; d++) shapes.set(d, [0, 10, 0], 20 + d, d % 2 === 0);
const units = {
  mirror,
  alpha: 0.5,
  visibility: FULL_VIEW,
  shapes,
  sizes: new Float32Array(64 * 4).fill(12),
  selected: () => false,
};
const minimap = new Minimap(UNITS, 12288, 12288);
minimap.place = { x: 8, y: 8, width: 280, height: 280 };
const vp = new OrbitCamera().viewProjection(mat4(), 1);
const canvas = { width: 2400, height: 2558, pixelRatio: 2 };
for (let i = 0; i < 200; i++) minimap.build(canvas, units, vp, 0);
const started = performance.now();
for (let i = 0; i < FRAMES; i++) {
  units.alpha = (i % 10) / 10;
  minimap.build(canvas, units, vp, 0);
}
const ms = (performance.now() - started) / FRAMES;
console.log(
  `minimap.build, ${UNITS} units: ${(ms * 1000).toFixed(1)} µs per frame (${minimap.count} dots)`,
);
