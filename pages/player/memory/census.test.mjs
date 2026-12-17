import assert from "node:assert/strict";
import { test } from "node:test";
import { censusOf, installCensus, textureBytes } from "./census.mjs";

// A scope with stand-ins of the browser's constructors the census wraps.
function fakeScope() {
  class GPUBuffer {
    destroy() {}
  }
  class GPUTexture {
    destroy() {}
  }
  return {
    Worker: class {
      terminate() {}
    },
    AudioContext: class {
      close() {}
      decodeAudioData() {
        return Promise.resolve({ length: 100, numberOfChannels: 2 });
      }
    },
    URL: { createObjectURL: () => "blob:x", revokeObjectURL: () => {} },
    GPUDevice: class {
      createBuffer() {
        return new GPUBuffer();
      }
      createTexture() {
        return new GPUTexture();
      }
    },
    GPUBuffer,
    GPUTexture,
    OffscreenCanvas: class {},
    GPUQueue: class {
      writeBuffer() {}
      writeTexture() {}
      submit() {}
    },
    WebGL2RenderingContext: class {
      createTexture() {
        return {};
      }
      deleteTexture() {}
    },
  };
}

test("workers made and terminated are counted", () => {
  const scope = fakeScope();
  const counts = installCensus(scope);
  new scope.Worker("a.js");
  new scope.Worker("b.js").terminate();
  assert.equal(counts.workers, 2);
  assert.equal(counts.workersGone, 1);
});

test("GPU buffers count their bytes until destroyed", () => {
  const scope = fakeScope();
  const counts = installCensus(scope);
  const device = new scope.GPUDevice();
  device.createBuffer({ size: 1000 });
  device.createBuffer({ size: 24 }).destroy();
  assert.deepEqual([counts.gpuBuffers, counts.gpuBuffersGone, counts.gpuBufferBytes], [2, 1, 1000]);
});

test("a texture is counted at 4 bytes a texel per layer and sample", () => {
  assert.equal(textureBytes({ size: [8, 4] }), 128);
  assert.equal(textureBytes({ size: { width: 2, height: 2, depthOrArrayLayers: 3 } }), 48);
  assert.equal(textureBytes({ size: [2, 2], sampleCount: 4 }), 64);
});

test("decoded audio is counted once its promise settles, object URLs both ways", async () => {
  const scope = fakeScope();
  const counts = installCensus(scope);
  await new scope.AudioContext().decodeAudioData(new ArrayBuffer(8));
  scope.URL.revokeObjectURL(scope.URL.createObjectURL({}));
  assert.deepEqual(
    [counts.audioContexts, counts.decodedAudio, counts.decodedAudioBytes],
    [1, 1, 800],
  );
  assert.deepEqual([counts.objectUrls, counts.objectUrlsGone], [1, 1]);
});

test("the census is installed once per scope", () => {
  const scope = fakeScope();
  assert.equal(censusOf(scope), null);
  const counts = installCensus(scope);
  assert.equal(installCensus(scope), counts);
  new scope.Worker("a.js");
  assert.equal(counts.workers, 1);
});

test("offscreen canvases and WebGL textures made and deleted are counted", () => {
  const scope = fakeScope();
  const counts = installCensus(scope);
  new scope.OffscreenCanvas(1, 1);
  const gl = new scope.WebGL2RenderingContext();
  gl.deleteTexture(gl.createTexture());
  gl.createTexture();
  assert.deepEqual([counts.offscreenCanvases, counts.glTextures, counts.glTexturesGone], [1, 2, 1]);
});

test("bytes written to a WebGPU queue and its submits are counted", () => {
  const scope = fakeScope();
  const counts = installCensus(scope);
  const queue = new scope.GPUQueue();
  queue.writeBuffer({}, 0, new Uint8Array(100));
  queue.writeBuffer({}, 0, new Uint8Array(100), 0, 40);
  queue.writeTexture({}, new Uint8Array(16), {}, {});
  queue.submit([]);
  assert.deepEqual([counts.gpuWriteBytes, counts.gpuSubmits], [156, 1]);
});

test("waitAsync calls and posted messages are counted", () => {
  const scope = { ...fakeScope(), Atomics: { waitAsync: () => ({}) }, postMessage() {} };
  const counts = installCensus(scope);
  scope.Atomics.waitAsync(null, 0, 0);
  scope.postMessage({});
  assert.deepEqual([counts.waitAsyncs, counts.messagesPosted], [1, 1]);
});
