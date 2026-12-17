import assert from "node:assert/strict";
import { test } from "node:test";
import { type GroundTextures, solidTexture, type TextureData } from "../../../scene/dist/index.js";
import { GL_RGBA8 } from "../backend/formats.ts";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { GroundGl } from "./ground.ts";

const CAPS = { s3tc: true, astc: false, etc2: false, anisotropy: 16 };

// A ground with only a distribution texture (the record as a map without textures names it).
function ground(distribution: TextureData): GroundTextures {
  return {
    record: {
      diffuseAlpha: false,
      splatScales: [0, 0, 0, 0],
      splatMults: [0, 0, 0, 0],
      ambient: [0, 0, 0],
      diffuse: [0, 0, 0],
      specular: [0, 0, 0],
      detailTex: "",
      splatDistrTex: "maps/d.dds",
      splatDetailNormalTex: ["", "", "", ""],
      blendNormalsTex: "",
      specularTex: "",
    },
    tiles: null,
    distribution,
    splatNormals: null,
    blendNormals: null,
    specular: null,
    flipDistribution: true,
    flipBlendNormals: false,
    flipSpecular: false,
  };
}

const bgra = (): TextureData => ({ ...solidTexture([10, 20, 30, 40]), format: "bgra8unorm" });

test("a BGRA distribution goes up as RGBA8", () => {
  const { gl, calls } = fakeGl();
  new GroundGl(gl, CAPS).set(ground(bgra()));
  const storage = argsOf(calls, "texStorage2D").map((a) => a[2]);
  assert.ok(storage.includes(GL_RGBA8));
});

test("a texture that cannot go up leaves the ground's textures as they were", () => {
  const { gl, calls } = fakeGl();
  const pass = new GroundGl(gl, CAPS);
  const before = [pass.tiles, pass.distribution, pass.specular];
  const deletedBefore = argsOf(calls, "deleteTexture").length;
  const bc7 = { ...solidTexture([0, 0, 0, 0]), format: "bc7-rgba-unorm" } as TextureData;
  assert.throws(() => pass.set(ground(bc7)), /cannot take bc7/);
  assert.deepEqual([pass.tiles, pass.distribution, pass.specular], before);
  const deleted = argsOf(calls, "deleteTexture")
    .slice(deletedBefore)
    .map((a) => a[0]);
  assert.ok(deleted.every((t) => !before.includes(t as WebGLTexture)));
});

test("a new ground deletes the textures it replaces", () => {
  const { gl, calls } = fakeGl();
  const pass = new GroundGl(gl, CAPS);
  const old = pass.distribution;
  pass.set(ground(solidTexture([1, 2, 3, 4])));
  assert.ok(argsOf(calls, "deleteTexture").some((a) => a[0] === old));
  assert.notEqual(pass.distribution, old);
});
