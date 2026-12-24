import assert from "node:assert/strict";
import { test } from "node:test";
import { FALLBACK_WATER, waterLook } from "../terrain/water-look.ts";
import { bytesPerCall } from "../testing/alloc-meter.ts";
import { FrameUniforms, Mode, U } from "./frame-uniforms.ts";

const CALLS = 3; // a run takes milliseconds
const MEGABYTE = 1e6; // a run's garbage, much above its uniforms (4 KB) and below the boxing

function uniforms(): FrameUniforms {
  // 3 x 2 heightmap vertices, heights 1..6, 8 elmos a square
  const heights = Float32Array.of(1, 2, 3, 4, 5, 6);
  return new FrameUniforms({ heights, width: 3, height: 2, squareSize: 8 });
}

function words(u: FrameUniforms, at: number): number[] {
  return [...new Uint32Array(u.data.buffer, at * 4, 4)];
}

test("the terrain's size is words; its scale and height range floats", () => {
  const u = uniforms();
  assert.deepEqual(words(u, U.terrain), [3, 2, 0, 0]);
  assert.deepEqual([...u.data.subarray(U.terrainScale, U.terrainScale + 3)], [8, 1, 6]);
});

test("the height range of a large map is found without garbage", () => {
  const cells = 1024 * 1024;
  const heights = new Float32Array(cells).fill(2);
  heights[5] = -3;
  heights[cells - 1] = 9;
  const build = () => new FrameUniforms({ heights, width: 1024, height: 1024, squareSize: 8 });
  assert.deepEqual([...build().data.subarray(U.terrainScale, U.terrainScale + 3)], [8, -3, 9]);
  // Per run, once the loop is optimised: until then it boxes the numbers it reads, as many as
  // it runs unoptimised, which depends on how busy the machine is (3 to 30 MB a run). Iterators
  // would make 120 MB a run, optimised or not.
  assert.ok(bytesPerCall(build, CALLS, MEGABYTE) < MEGABYTE);
});

test("markers start on, colour mode, untextured", () => {
  const u = uniforms();
  assert.deepEqual(words(u, U.mode), [Mode.Colour, 0, 1, 0]);
});

test("class mode and the texture switch are words of the mode vector", () => {
  const u = uniforms();
  u.setMode(Mode.Classes);
  u.setTextured(true);
  assert.deepEqual(words(u, U.mode), [Mode.Classes, 1, 1, 0]);
  assert.equal(u.textured, true);
});

test("the sun is normalised and carries the terrain's ambient light", () => {
  const u = uniforms();
  u.setLighting({
    sunDirection: [0, 3, 4],
    modelAmbient: [0.1, 0.2, 0.3],
    modelDiffuse: [1, 1, 1],
    modelSpecular: [1, 1, 1],
    specularExponent: 50,
  });
  const sun = [...u.data.subarray(U.sun, U.sun + 4)].map((v) => Math.round(v * 100) / 100);
  assert.deepEqual(sun, [0, 0.6, 0.8, 0.35]);
  assert.equal(u.data[U.modelAmbient + 3], 50);
});

test("water is drawn only when the map has it", () => {
  const u = uniforms();
  assert.equal(u.hasWater, false);
  u.setWater(true, waterLook([0.1, 0.2, 0.3], null));
  assert.equal(u.hasWater, true);
});

test("the water's look goes where the shaders read it", () => {
  const u = uniforms();
  u.setWater(true, {
    ...FALLBACK_WATER,
    base: [0.05, 0.7, 0.6],
    specularColour: [0.5, 0.6, 0.6],
    specularFactor: 2,
    fresnelMax: 1.6,
  });
  const at = (offset: number) =>
    [...u.data.subarray(offset, offset + 4)].map((v) => Math.round(v * 100) / 100);
  assert.deepEqual(at(U.waterBase), [0.05, 0.7, 0.6, FALLBACK_WATER.ambientFactor]);
  assert.deepEqual(at(U.waterSpecular), [1, 1.2, 1.2, FALLBACK_WATER.fresnelMin]);
  assert.deepEqual(at(U.waterFresnel), [1.6, FALLBACK_WATER.fresnelPower, 0, 0]);
});

test("the bars' scale and height start at 1 and are set as floats", () => {
  const u = uniforms();
  assert.deepEqual([...u.data.subarray(U.ui, U.ui + 2)], [1, 1]);
  u.setBars(1.5, 2);
  assert.deepEqual([...u.data.subarray(U.ui, U.ui + 2)], [1.5, 2]);
});

test("the selection rings' opacity and the fog's strength start at the defaults and are set", () => {
  const u = uniforms();
  assert.deepEqual(
    [...u.data.subarray(U.ui + 2, U.ui + 4)].map((v) => Math.round(v * 100)),
    [90, 100],
  );
  u.setLooks(0.5, 1.5);
  assert.deepEqual([...u.data.subarray(U.ui + 2, U.ui + 4)], [0.5, 1.5]);
});

test("the sky colour is off until a map sets one, and then comes with a 1", () => {
  const u = uniforms();
  assert.deepEqual([...u.data.subarray(U.sky, U.sky + 4)], [0, 0, 0, 0]);
  u.setSky([0.8, 0.6, 0.5]);
  assert.deepEqual(
    [...u.data.subarray(U.sky, U.sky + 4)].map((v) => Math.fround(v)),
    [0.8, 0.6, 0.5, 1].map((v) => Math.fround(v)),
  );
  u.setSky(null);
  assert.deepEqual([...u.data.subarray(U.sky, U.sky + 4)], [0, 0, 0, 0]);
});

test("the sun's strength on the ground is its colour's brightness, the engine's default until set", () => {
  const u = uniforms();
  const strength = () => u.data[U.terrainScale + 3] as number;
  assert.ok(Math.abs(strength() - 0.5) < 1e-6);
  u.setGroundSun([1, 0, 0]);
  assert.ok(Math.abs(strength() - 0.299) < 1e-6);
});

test("the ground under water is left out only on a map with void water", () => {
  const u = uniforms();
  u.setSurroundings({ endlessOcean: true, voidWater: false, plane: null, extension: true });
  assert.equal(u.voidWater, false);
  u.setSurroundings({ endlessOcean: false, voidWater: true, plane: null, extension: true });
  assert.equal(u.voidWater, true);
});
