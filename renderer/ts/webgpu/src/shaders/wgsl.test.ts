import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Effect,
  FLAT,
  PixelClass,
  SHADER_CONSTANTS,
  Shape,
  U,
  UNIFORM_FLOATS,
} from "../../../scene/dist/index.js";
import * as shaders from "./wgsl.ts";

// Every exported shader, as one text.
const wgsl = Object.values(shaders).join("\n");

// The `const NAME = <n>u;` declarations of the shaders whose name starts with prefix.
function constants(prefix: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const [, name, value] of wgsl.matchAll(/const (\w+) = (\d+)u;/g))
    if (name?.startsWith(prefix)) found.set(name.slice(prefix.length), Number(value));
  return found;
}

// skyLight -> SKY_LIGHT, Terrain -> TERRAIN
const upperSnake = (name: string) => name.replace(/(?<=[a-z])(?=[A-Z])/g, "_").toUpperCase();

// The fields of `struct Frame` with their offsets in floats.
function frameFields(): Map<string, number> {
  const body = /struct Frame \{([^}]*)\}/.exec(wgsl)?.[1] ?? "";
  const fields = new Map<string, number>();
  let at = 0;
  for (const [, name, type] of body.matchAll(/(\w+): (\w+),/g)) {
    fields.set(name as string, at);
    at += type === "mat4x4f" ? 16 : 4;
  }
  fields.set("(end)", at);
  return fields;
}

test("the shaders' effect bits are quality.ts's", () => {
  const expected = Object.entries(Effect).map(([name, bit]) => [upperSnake(name), bit]);
  assert.deepEqual([...constants("FX_")].sort(), expected.sort());
});

test("the shaders' pixel classes are pixel-census.ts's (sky is the clear colour)", () => {
  const expected = Object.entries(PixelClass)
    .filter(([name]) => name !== "Sky")
    .map(([name, value]) => [upperSnake(name), value]);
  assert.deepEqual([...constants("CLASS_")].sort(), expected.sort());
});

test("the frame uniforms are laid out as the shaders' struct Frame", () => {
  const expected = new Map<string, number>([
    ["viewProjection", 0],
    ...Object.entries(U),
    ["(end)", UNIFORM_FLOATS],
  ]);
  assert.deepEqual(frameFields(), expected);
});

test("the cloud shader's particle shapes are particle-systems.ts's", () => {
  const expected = Object.entries(Shape).map(([name, value]) => [upperSnake(name), value]);
  assert.deepEqual([...constants("SHAPE_")].sort(), expected.sort());
  assert.match(wgsl, new RegExp(`const SHAPE_FLAT = 0x${FLAT.toString(16)}u;`));
});

test("every shader starts with the scene's constants by their SCENE_ names", () => {
  for (const [name, value] of Object.entries(SHADER_CONSTANTS))
    assert.match(shaders.SCENE_CONSTANTS, new RegExp(`^const SCENE_${name} = ${value};$`, "m"));
  assert.ok(shaders.TERRAIN_SHADER.startsWith(shaders.SCENE_CONSTANTS));
});

test("the minimap's picture is shaded under water by the terrain's depth, as the ground is", () => {
  assert.match(
    shaders.MINIMAP_SHADER,
    /seaFloor\(vec3f\(1\.0\), 1\.0, terrainAt\(world\.x, world\.y\)\)/,
  );
  assert.match(shaders.TERRAIN_SHADER, /fn seaFloor\(/);
});

test("a unit under soot keeps most of its team's colour", () => {
  const [, most] = /return ([\d.]+) \* smoothstep\(0\.0, resistance/.exec(wgsl) ?? [];
  const [, taken] = /return 1\.0 - ([\d.]+) \* burn;/.exec(wgsl) ?? [];
  assert.ok(Number(most) * Number(taken) <= 0.5, `${most} of the surface, ${taken} of the colour`);
});
