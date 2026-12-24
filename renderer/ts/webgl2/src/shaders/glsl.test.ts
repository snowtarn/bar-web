import assert from "node:assert/strict";
import { test } from "node:test";
import { PixelClass, SHADER_CONSTANTS } from "../../../scene/dist/index.js";
import {
  UNIT_GROUND_WGSL,
  UNIT_VARIETY_WGSL,
} from "../../../webgpu/dist/shaders/wgsl.generated.js";
import {
  BEAM_SHADER,
  CLOUD_SHADER,
  EDGE_SHADER,
  EFFECT_SHADER,
  FRAME_UNIFORMS,
  GROUND_CONTACT_SHADER,
  GROUND_TRACK_SHADER,
  MINIMAP_SHADER,
  MODEL_SHADER,
  PROJECTILE_SHADER,
  SHADOW_SHAPE_SHADER,
  SNOW_SHADER,
  TERRAIN_SHADER,
} from "../../../webgpu/dist/shaders/wgsl.js";
import { MODEL_FRAG, SNOW_VERT, UNIT_GROUND_GLSL, UNIT_VARIETY_GLSL } from "./glsl.generated.ts";
import {
  BAR_FRAGMENT,
  BEAM_FRAGMENT,
  BEAM_VERTEX,
  blockMembers,
  CLOUD_FRAGMENT,
  CLOUD_GROUND_VERTEX,
  CLOUD_VERTEX,
  EDGE_FRAGMENT,
  EFFECT_VERTEX,
  FOLD_FRAGMENT,
  FRAME_BLOCK,
  FULL_SCREEN_VERTEX,
  GLOW_FRAGMENT,
  GROUND_BLOB_FRAGMENT,
  GROUND_CONTACT_FRAGMENT,
  GROUND_PLATE_FRAGMENT,
  GROUND_TRACK_FRAGMENT,
  ICON_FRAGMENT,
  JET_FRAGMENT,
  MAP_FRAGMENT,
  modelSources,
  PROJECTILE_VERTEX,
  RANGE_RING_FRAGMENT,
  RING_FRAGMENT,
  SCENE_DEFINES,
  SHADOW_SHAPE_FRAGMENT,
  SHADOW_SHAPE_VERTEX,
  SNOW_FRAGMENT,
  shader,
  shapeSources,
  TERRAIN_FRAGMENT,
  WATER_FRAGMENT,
  WATER_PARTICLE_FRAGMENT,
} from "./glsl.ts";

test("the frame block has WGSL's struct Frame's members in its order", () => {
  const wgsl = blockMembers(FRAME_UNIFORMS, "Frame");
  assert.equal(wgsl.length, 28);
  assert.deepEqual(blockMembers(FRAME_BLOCK, "Frame"), wgsl);
});

test("the ground and minimap blocks have WGSL's members in their order", () => {
  assert.deepEqual(
    blockMembers(TERRAIN_FRAGMENT, "Ground"),
    blockMembers(TERRAIN_SHADER, "Ground"),
  );
  assert.deepEqual(blockMembers(MAP_FRAGMENT, "Minimap"), blockMembers(MINIMAP_SHADER, "Minimap"));
});

// The shader's own numbers by name: `const float A = 1.0;`, `const A = vec2f(1.0, 2.0);`
function numbers(source: string, prefix: RegExp): Record<string, string> {
  const declared = source.matchAll(
    /^const (?:float |vec2 |uint |vec3 |int )?(\w+)(?:\[\d\])? = (?:vec[23]f?|array|float\[\d\])?([^;]*);/gm,
  );
  return Object.fromEntries(
    [...declared].map((m) => [m[1], m[2]]).filter(([name]) => prefix.test(name as string)),
  );
}

test("blasts clear the ground and light it by WGSL's numbers", () => {
  const pairs: [string, string, RegExp, number][] = [
    [EFFECT_VERTEX, EFFECT_SHADER, /^NEARER_/, 2],
    [CLOUD_FRAGMENT, CLOUD_SHADER, /^FLAT_SOFT/, 1],
    [CLOUD_VERTEX, CLOUD_SHADER, /^NEARER_/, 2],
    [CLOUD_GROUND_VERTEX, CLOUD_SHADER, /^(GROUND_LIFT|GROUND_NEARER|CLIMB)/, 4],
    [TERRAIN_FRAGMENT, TERRAIN_SHADER, /^LIGHT_/, 5],
  ];
  for (const [glsl, wgsl, prefix, count] of pairs) {
    assert.equal(Object.keys(numbers(wgsl, prefix)).length, count);
    assert.deepEqual(numbers(glsl, prefix), numbers(wgsl, prefix));
  }
});

test("Ultra's shadows, particles and shots have WGSL's numbers", () => {
  const pairs: [string, string, RegExp, number][] = [
    [TERRAIN_FRAGMENT, TERRAIN_SHADER, /^(SUN_WIDTH|WIDEST|SEARCHED|TAPS|NARROW|SHADE_EDGE)$/, 6],
    [SHADOW_SHAPE_VERTEX, SHADOW_SHAPE_SHADER, /^(HALO|FILLED|SOFT|LIFT)/, 5],
    [CLOUD_FRAGMENT, CLOUD_SHADER, /^(SMOKE_TONE|DUST_TONE|SOIL)$/, 3],
    [PROJECTILE_VERTEX, PROJECTILE_SHADER, /^(STREAK_|MOST_TAIL)/, 3],
    [BEAM_VERTEX + BEAM_FRAGMENT, BEAM_SHADER, /^(WIDE|COVERING|GLOW_WIDTH)/, 4],
  ];
  for (const [glsl, wgsl, prefix, count] of pairs) {
    assert.equal(Object.keys(numbers(wgsl, prefix)).length, count);
    assert.deepEqual(numbers(glsl, prefix), numbers(wgsl, prefix));
  }
});

test("Ultra's shapes have WGSL's words", () => {
  const words = (source: string, name: string) =>
    Object.entries(numbers(source, new RegExp(`^${name}`))).sort();
  const wgsl = words(CLOUD_SHADER, "SHAPE_(?!RING)"); // the ring is what is left there
  assert.equal(wgsl.length, 16);
  assert.deepEqual(words(CLOUD_FRAGMENT, "SHAPE_"), wgsl);
  for (const source of [EFFECT_VERTEX, GLOW_FRAGMENT])
    for (const round of ["HALO", "STREAK"])
      assert.deepEqual(words(source, `${round}$`), words(EFFECT_SHADER, `${round}$`));
});

test("the looks have WGSL's bits, and light and tone its numbers", () => {
  const all =
    /^(LOOK_(?!AIR|CLOUDS|RELIEF|VARIETY|CLIFFS|MATTER|DRIFTS)|WARM|COOL|SUN_GAIN|SHEEN|DARKER|BRIGHTER|GLEAM_)/;
  const wgsl = numbers(FRAME_UNIFORMS, all);
  assert.equal(Object.keys(wgsl).length, 18);
  assert.deepEqual(numbers(TERRAIN_FRAGMENT, all), wgsl);
});

test("units differ and take on the ground's light by WGSL's numbers", () => {
  const all = /./;
  assert.ok(Object.keys(numbers(UNIT_VARIETY_WGSL, all)).length > 10);
  assert.deepEqual(numbers(UNIT_VARIETY_GLSL, all), numbers(UNIT_VARIETY_WGSL, all));
  assert.deepEqual(numbers(UNIT_GROUND_GLSL, all), numbers(UNIT_GROUND_WGSL, all));
  const standing = /^(BRIGHT_|RIM|TEAM_GLOW)/;
  assert.equal(Object.keys(numbers(MODEL_SHADER, standing)).length, 5);
  assert.deepEqual(numbers(MODEL_FRAG, standing), numbers(MODEL_SHADER, standing));
});

test("water and the land beyond the map have WGSL's numbers", () => {
  const own = /^(SHALLOW|DEEP|FOAM|WAVE)_(?!LAYER)/;
  const water = numbers(TERRAIN_SHADER, own);
  assert.equal(Object.keys(water).length, 7);
  assert.deepEqual(numbers(TERRAIN_FRAGMENT, own), water);
  const beyond = numbers(EDGE_SHADER, /^BEYOND_/);
  assert.equal(Object.keys(beyond).length, 4);
  assert.deepEqual(numbers(EDGE_FRAGMENT, /^BEYOND_/), beyond);
});

test("the richer ground has WGSL's looks and numbers", () => {
  const own =
    /^(LOOK_(RELIEF|VARIETY|CLIFFS|MATTER|DRIFTS)|CLIFF|SLABS|MATTER_|CLOSE|WIDE(?!ST)|MEETING|LEAST|BENT|SAND|GRAVEL|GRASS|ROCK|SNOW|EARTH)/;
  const wgsl = numbers(TERRAIN_SHADER, own);
  assert.equal(Object.keys(wgsl).length, 26);
  assert.deepEqual(numbers(TERRAIN_FRAGMENT, own), wgsl);
});

test("soil at walls and tracks have WGSL's numbers", () => {
  for (const [glsl, wgsl, count] of [
    [GROUND_CONTACT_FRAGMENT, GROUND_CONTACT_SHADER, 4],
    [GROUND_TRACK_FRAGMENT, GROUND_TRACK_SHADER, 2],
  ] as const) {
    const own = /^(EARTH|SOILED|PICTURE_LEVEL|FEET|PRESSED)/;
    assert.equal(Object.keys(numbers(wgsl, own)).length, count);
    assert.deepEqual(numbers(glsl, own), numbers(wgsl, own));
  }
});

// Textures a fragment shader reads with the looks: WebGL2 is certain to have 16.
test("the ground reads no more textures than every device has", () => {
  const samplers = [...TERRAIN_FRAGMENT.matchAll(/^uniform (?:highp )?u?sampler\w+ (\w+);/gm)];
  const names = new Set(samplers.map((m) => m[1]).filter((name) => name !== "waveTexture"));
  assert.ok(names.size <= 16, [...names].join(" "));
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
  shadowShapes: SHADOW_SHAPE_FRAGMENT,
  groundPlates: GROUND_PLATE_FRAGMENT,
  groundContacts: GROUND_CONTACT_FRAGMENT,
  tracks: GROUND_TRACK_FRAGMENT,
  wreckPlates: GROUND_BLOB_FRAGMENT,
  jets: JET_FRAGMENT,
  waterEffects: WATER_PARTICLE_FRAGMENT,
  snow: SNOW_FRAGMENT,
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

test("what casts a shadow is drawn from the sun and reads no shadow map", () => {
  const [vertex, fragment] = modelSources("unitShadows");
  assert.match(vertex, /#define SHADOW\n/);
  assert.doesNotMatch(fragment, /shadowMap/);
});

test("the minimap's picture is shaded under water by the terrain's depth, as the ground is", () => {
  assert.match(MAP_FRAGMENT, /seaFloor\(vec3\(1\.0\), 1\.0, terrainAt\(world\.x, world\.y\)\)/);
  assert.match(TERRAIN_FRAGMENT, /vec3 seaFloor\(/);
});

test("a unit under soot keeps most of its team's colour", () => {
  const [, most] = /return ([\d.]+) \* smoothstep\(0\.0, resistance/.exec(MODEL_FRAG) ?? [];
  const [, taken] = /return 1\.0 - ([\d.]+) \* burn;/.exec(MODEL_FRAG) ?? [];
  assert.ok(Number(most) * Number(taken) <= 0.5, `${most} of the surface, ${taken} of the colour`);
});

test("snowflakes are as large in both backends, and none under two pixels to twinkle", () => {
  const sizes = (source: string) =>
    /const (?:float )?LEAST = 2\.0;/.test(source) && /FLAKE = ([\d.]+)/.exec(source)?.[1];
  assert.equal(sizes(SNOW_VERT), "3.8");
  assert.equal(sizes(SNOW_SHADER), "3.8");
});
