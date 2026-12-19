import assert from "node:assert/strict";
import { test } from "node:test";
import { PixelClass, SHADER_CONSTANTS } from "../../../scene/dist/index.js";
import {
  FRAME_UNIFORMS,
  MINIMAP_SHADER,
  TERRAIN_SHADER,
} from "../../../webgpu/dist/shaders/wgsl.js";
import {
  BAR_FRAGMENT,
  BLOB_FRAGMENT,
  blockMembers,
  FOLD_FRAGMENT,
  FRAME_BLOCK,
  FULL_SCREEN_VERTEX,
  GLOW_FRAGMENT,
  ICON_FRAGMENT,
  MAP_FRAGMENT,
  modelSources,
  RANGE_RING_FRAGMENT,
  RING_FRAGMENT,
  SCENE_DEFINES,
  shader,
  shapeSources,
  TERRAIN_FRAGMENT,
  WATER_FRAGMENT,
} from "./glsl.ts";

test("the frame block has WGSL's struct Frame's members in its order", () => {
  const wgsl = blockMembers(FRAME_UNIFORMS, "Frame");
  assert.equal(wgsl.length, 25);
  assert.deepEqual(blockMembers(FRAME_BLOCK, "Frame"), wgsl);
});

test("the ground and minimap blocks have WGSL's members in their order", () => {
  assert.deepEqual(
    blockMembers(TERRAIN_FRAGMENT, "Ground"),
    blockMembers(TERRAIN_SHADER, "Ground"),
  );
  assert.deepEqual(blockMembers(MAP_FRAGMENT, "Minimap"), blockMembers(MINIMAP_SHADER, "Minimap"));
});

test("a shader starts with its version, the scene's constants, then its defines", () => {
  const source = shader("void main() {}", ["FEATURES", "PARTICLES=16"]);
  assert.ok(source.startsWith(`#version 300 es\n${SCENE_DEFINES}#define FEATURES\n`));
  assert.match(source, /\n#define PARTICLES 16\nvoid main\(\) \{\}$/);
});

test("the scene's constants are defined by their SCENE_ names", () => {
  for (const [name, value] of Object.entries(SHADER_CONSTANTS))
    assert.match(SCENE_DEFINES, new RegExp(`^#define SCENE_${name} ${value}$`, "m"));
});

test("the fold's shaders stand alone: no frame block to bind while uploading", () => {
  for (const source of [FOLD_FRAGMENT, FULL_SCREEN_VERTEX]) {
    assert.match(source, /^#version 300 es\n/);
    assert.doesNotMatch(source, /uniform Frame/);
  }
});

// Every fragment shader of the scene (not the minimap's or the fold's, which
// class mode does not draw) answers class mode: it writes what the pixel is
// (a classColour, or the models' and shots' own) or discards.
const SCENE_FRAGMENTS: Record<string, string> = {
  terrain: TERRAIN_FRAGMENT,
  water: WATER_FRAGMENT,
  models: modelSources("units")[1],
  featureModels: modelSources("features")[1],
  shapes: shapeSources(false)[1],
  featureShapes: shapeSources(true)[1],
  bars: BAR_FRAGMENT,
  icons: ICON_FRAGMENT,
  glow: GLOW_FRAGMENT,
  rings: RING_FRAGMENT,
  ranges: RANGE_RING_FRAGMENT,
  blobs: BLOB_FRAGMENT,
};

test("every scene fragment shader has its class mode", () => {
  for (const [name, source] of Object.entries(SCENE_FRAGMENTS))
    assert.match(source.split("void main()")[1] ?? "", /classMode\(\)/, name);
});

test("the classes are the scene's (pixel-census.ts)", () => {
  const declared = Object.fromEntries(
    [...TERRAIN_FRAGMENT.matchAll(/const uint CLASS_(\w+) = (\d+)u;/g)].map((m) => [
      m[1],
      Number(m[2]),
    ]),
  );
  const { Sky: _, ...classes } = PixelClass;
  const expected = Object.fromEntries(
    Object.entries(classes).map(([name, value]) => [name.toUpperCase(), value]),
  );
  assert.deepEqual(declared, expected);
});

test("the minimap's picture is shaded under water by the terrain's depth, as the ground is", () => {
  assert.match(MAP_FRAGMENT, /seaFloor\(vec3\(1\.0\), 1\.0, terrainAt\(world\.x, world\.y\)\)/);
  assert.match(TERRAIN_FRAGMENT, /vec3 seaFloor\(/);
});
