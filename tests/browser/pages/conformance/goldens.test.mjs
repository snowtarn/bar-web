import assert from "node:assert/strict";
import { test } from "node:test";
import { goldensFor } from "./goldens.mjs";

test("WebGPU adapters keep their names", () => {
  assert.equal(goldensFor("google swiftshader"), "google-swiftshader");
  assert.equal(goldensFor("apple metal-3"), "apple-metal-3");
});

test("WebGL2 on ANGLE is named by vendor and how it draws, without versions", () => {
  const llvmpipe =
    "webgl2 ANGLE (Mesa, Vulkan 1.4.318 (llvmpipe (LLVM 20.1.2 128 bits) (0x00000000)), llvmpipe)";
  assert.equal(goldensFor(llvmpipe), "webgl2-mesa-llvmpipe");
  const mac = "webgl2 ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)";
  assert.equal(goldensFor(mac), "webgl2-apple-metal");
  const swiftshader =
    "webgl2 ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)";
  assert.equal(goldensFor(swiftshader), "webgl2-google-swiftshader");
});

test("another GL renderer is named by its device", () => {
  assert.equal(
    goldensFor("webgl2 ANGLE (NVIDIA, NVIDIA GeForce RTX 4070, D3D11)"),
    "webgl2-nvidia-nvidia-geforce-rtx-4070",
  );
  assert.equal(goldensFor("webgl2 Mali-G78"), "webgl2-mali-g78");
});
