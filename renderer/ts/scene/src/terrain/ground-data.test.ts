import assert from "node:assert/strict";
import { test } from "node:test";
import type { GroundRecord } from "../reader/records.ts";
import { GroundBlock, type GroundTextures, groundBytes, groundUniforms } from "./ground-data.ts";
import { solidTexture } from "./texture-data.ts";

const RECORD: GroundRecord = {
  diffuseAlpha: true,
  splatScales: [0.016, 0.016, 0.004, 0.006],
  splatMults: [1.4, 0.6, 0.6, 0.5],
  ambient: [0.5, 0.5, 0.5],
  diffuse: [1, 0.75, 0.5],
  specular: [0, 0, 0],
  detailTex: "",
  splatDistrTex: "maps/d.dds",
  splatDetailNormalTex: ["a", "b", "c", "d"],
  blendNormalsTex: "maps/n.dds",
  specularTex: "maps/s.dds",
};

function ground(overrides: Partial<GroundTextures>): GroundTextures {
  const tile = solidTexture([1, 2, 3, 4]);
  return {
    record: RECORD,
    tiles: { pagesX: 3, pagesZ: 2, pageTexels: 4096, levels: [new Uint8Array(10)] },
    distribution: tile,
    splatNormals: [tile, tile, tile, tile],
    blendNormals: tile,
    specular: tile,
    flipDistribution: true,
    flipBlendNormals: false,
    flipSpecular: true,
    ...overrides,
  };
}

test("the uniforms switch on what the ground has", () => {
  const u32 = new Uint32Array(groundUniforms(ground({})));
  assert.deepEqual([...u32.subarray(0, 6)], [1, 1, 1, 1, 1, 0]);
  const without = new Uint32Array(groundUniforms(ground({ tiles: null, distribution: null })));
  assert.deepEqual([...without.subarray(0, 3)], [0, 0, 1]);
});

test("the uniforms say whether the specular texture is there and flipped", () => {
  assert.deepEqual([...new Uint32Array(groundUniforms(ground({}))).subarray(32, 34)], [1, 1]);
  const without = new Uint32Array(groundUniforms(ground({ specular: null, flipSpecular: false })));
  assert.deepEqual([...without.subarray(32, 34)], [0, 0]);
});

test("the uniforms carry the pages, the splats and the ground light", () => {
  const f32 = new Float32Array(groundUniforms(ground({})));
  assert.deepEqual([...f32.subarray(8, 12)], [3, 2, 4096, 1]);
  assert.deepEqual([...f32.subarray(16, 20)], RECORD.splatMults.map(Math.fround));
  assert.deepEqual([...f32.subarray(24, 27)], [1, 0.75, 0.5]);
});

test("no ground: every flag off", () => {
  assert.deepEqual([...new Uint32Array(groundUniforms(null))].slice(0, 4), [0, 0, 0, 0]);
});

test("the GPU bytes count the tile pages and each texture", () => {
  assert.equal(groundBytes(ground({})), 10 + 7 * 4);
});

test("the block a backend keeps writes the ground's words, or the empty ones while it is off", () => {
  const block = new GroundBlock();
  assert.deepEqual([...new Uint32Array(block.bytes(true))].slice(0, 3), [0, 0, 0]);
  block.set(ground({}));
  assert.deepEqual([...new Uint32Array(block.bytes(true))].slice(0, 3), [1, 1, 1]);
  assert.deepEqual([...new Uint32Array(block.bytes(false))].slice(0, 3), [0, 0, 0]);
});

test("the block keeps no texture data, only its uniform words", () => {
  const block = new GroundBlock();
  block.set(ground({}));
  for (const kept of Object.values(block)) assert.ok(kept instanceof ArrayBuffer);
});
