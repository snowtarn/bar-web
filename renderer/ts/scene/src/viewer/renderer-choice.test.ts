import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseRenderer, lostMessage, type Probes, rendererSetting } from "./renderer-choice.ts";

// A browser: secure page, WebGPU with an adapter, WebGL2; override what differs.
function browser(overrides: Partial<Probes> = {}): Probes {
  return {
    secureContext: true,
    hasWebGpuApi: true,
    requestAdapter: async () => true,
    webgl2: () => true,
    ...overrides,
  };
}

test("WebGPU when an adapter is offered, with nothing to tell", async () => {
  const choice = await chooseRenderer(browser(), null);
  assert.equal(choice.renderer, "webgpu");
  assert.equal(choice.message, null);
});

test("WebGL2 when WebGPU offers no adapter (a phone without the flag)", async () => {
  const choice = await chooseRenderer(browser({ requestAdapter: async () => false }), null);
  assert.equal(choice.renderer, "webgl2");
  assert.equal(choice.webgpu, "no-adapter");
  assert.match(choice.message ?? "", /no graphics adapter.*WebGL2 instead/);
});

test("a page without HTTPS is told apart from a browser without WebGPU", async () => {
  const insecure = await chooseRenderer(
    browser({ secureContext: false, webgl2: () => false }),
    null,
  );
  const old = await chooseRenderer(browser({ hasWebGpuApi: false, webgl2: () => false }), null);
  assert.equal(insecure.renderer, null);
  assert.equal(insecure.webgpu, "insecure-context");
  assert.match(insecure.message ?? "", /HTTPS/);
  assert.equal(old.webgpu, "no-webgpu");
  assert.doesNotMatch(old.message ?? "", /HTTPS/);
});

test("a failing adapter request falls back to WebGL2", async () => {
  const failing = browser({
    requestAdapter: async () => {
      throw new Error("lost");
    },
  });
  const choice = await chooseRenderer(failing, null);
  assert.equal(choice.webgpu, "adapter-failed");
  assert.equal(choice.renderer, "webgl2");
});

test("a forced renderer is used, or none with the reason", async () => {
  assert.equal((await chooseRenderer(browser(), "webgl2")).renderer, "webgl2");
  const noAdapter = browser({ requestAdapter: async () => false });
  const forced = await chooseRenderer(noAdapter, "webgpu");
  assert.equal(forced.renderer, null);
  assert.match(forced.message ?? "", /asked for/);
  const noGl = await chooseRenderer(browser({ webgl2: () => false }), "webgl2");
  assert.equal(noGl.renderer, null);
});

test("the setting forces a renderer, or leaves the choice", () => {
  assert.equal(rendererSetting("webgl2"), "webgl2");
  assert.equal(rendererSetting("webgpu"), "webgpu");
  assert.equal(rendererSetting("auto"), null);
  assert.equal(rendererSetting(null), null);
  assert.throws(() => rendererSetting("vulkan"), /not auto, webgpu or webgl2/);
});

test("a lost device is reported in words, with the browser's reason", () => {
  const message = lostMessage({ reason: "unknown", message: "GPU process crashed" });
  assert.match(message, /stopped working \(unknown: GPU process crashed\)\. Reload/);
});
