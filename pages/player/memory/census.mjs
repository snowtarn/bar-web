// Counts what a page or worker creates and lets go of, for finding what grows (memory=1;
// docs/safari.md). Wraps only what the scope has; changes nothing a page does.

// `<what>` made, `<what>Gone` let go of, `<what>Bytes` where sized.
const zeroCounts = () => ({
  workers: 0,
  workersGone: 0,
  audioContexts: 0,
  audioContextsGone: 0,
  decodedAudio: 0,
  decodedAudioBytes: 0,
  objectUrls: 0,
  objectUrlsGone: 0,
  bitmaps: 0,
  bitmapsGone: 0,
  gpuBuffers: 0,
  gpuBuffersGone: 0,
  gpuBufferBytes: 0,
  gpuTextures: 0,
  gpuTexturesGone: 0,
  gpuTextureBytes: 0,
  gpuWriteBytes: 0,
  gpuSubmits: 0,
  glTextures: 0,
  glTexturesGone: 0,
  offscreenCanvases: 0,
  messageChannels: 0,
  waitAsyncs: 0,
  messagesPosted: 0,
});

const CENSUS = Symbol.for("bar-web.census");

function wrapMethod(object, name, after) {
  const original = object?.[name];
  if (typeof original !== "function") return;
  object[name] = function (...args) {
    const result = original.apply(this, args);
    after(result, args, this);
    return result;
  };
}

const settled = (onSettled) => (result) => {
  if (typeof result?.then === "function") result.then(onSettled, () => {});
  else onSettled(result);
};

function countConstructor(scope, name, counts, key) {
  const Base = scope[name];
  if (typeof Base !== "function") return;
  scope[name] = class extends Base {
    constructor(...args) {
      super(...args);
      counts[key]++;
    }
  };
}

// 4 bytes a texel: a bound, not exact.
export function textureBytes(d) {
  const size = d?.size ?? {};
  const [w, h, layers] = Array.isArray(size)
    ? [size[0] ?? 1, size[1] ?? 1, size[2] ?? 1]
    : [size.width ?? 1, size.height ?? 1, size.depthOrArrayLayers ?? 1];
  return w * h * layers * 4 * Math.max(1, d?.sampleCount ?? 1);
}

function countWorkers(scope, counts) {
  countConstructor(scope, "Worker", counts, "workers");
  wrapMethod(scope.Worker?.prototype, "terminate", () => counts.workersGone++);
}

function countAudio(scope, counts) {
  countConstructor(scope, "AudioContext", counts, "audioContexts");
  const context = scope.BaseAudioContext?.prototype ?? scope.AudioContext?.prototype;
  wrapMethod(scope.AudioContext?.prototype, "close", () => counts.audioContextsGone++);
  wrapMethod(
    context,
    "decodeAudioData",
    settled((buffer) => {
      counts.decodedAudio++;
      counts.decodedAudioBytes += (buffer?.length ?? 0) * (buffer?.numberOfChannels ?? 0) * 4;
    }),
  );
}

function countUrlsAndBitmaps(scope, counts) {
  wrapMethod(scope.URL, "createObjectURL", () => counts.objectUrls++);
  wrapMethod(scope.URL, "revokeObjectURL", () => counts.objectUrlsGone++);
  wrapMethod(
    scope,
    "createImageBitmap",
    settled(() => counts.bitmaps++),
  );
  wrapMethod(scope.ImageBitmap?.prototype, "close", () => counts.bitmapsGone++);
}

function countGpu(scope, counts) {
  const sizes = new WeakMap();
  wrapMethod(scope.GPUDevice?.prototype, "createBuffer", (buffer, [d]) => {
    counts.gpuBuffers++;
    counts.gpuBufferBytes += d?.size ?? 0;
    if (buffer) sizes.set(buffer, d?.size ?? 0);
  });
  wrapMethod(scope.GPUDevice?.prototype, "createTexture", (texture, [d]) => {
    counts.gpuTextures++;
    counts.gpuTextureBytes += textureBytes(d);
    if (texture) sizes.set(texture, textureBytes(d));
  });
  const gone = (key, bytes) => (_r, _a, self) => {
    if (!sizes.has(self)) return;
    counts[key]++;
    counts[bytes] -= sizes.get(self);
    sizes.delete(self);
  };
  const queue = scope.GPUQueue?.prototype;
  wrapMethod(queue, "writeBuffer", (_r, [, , data, , size]) => {
    counts.gpuWriteBytes += size ?? data?.byteLength ?? 0;
  });
  wrapMethod(queue, "writeTexture", (_r, [, data]) => {
    counts.gpuWriteBytes += data?.byteLength ?? 0;
  });
  wrapMethod(queue, "submit", () => counts.gpuSubmits++);
  wrapMethod(scope.GPUBuffer?.prototype, "destroy", gone("gpuBuffersGone", "gpuBufferBytes"));
  wrapMethod(scope.GPUTexture?.prototype, "destroy", gone("gpuTexturesGone", "gpuTextureBytes"));
}

function countCanvasesAndChannels(scope, counts) {
  countConstructor(scope, "OffscreenCanvas", counts, "offscreenCanvases");
  countConstructor(scope, "MessageChannel", counts, "messageChannels");
  const gl = scope.WebGL2RenderingContext?.prototype;
  wrapMethod(gl, "createTexture", () => counts.glTextures++);
  wrapMethod(gl, "deleteTexture", (_r, [texture]) => {
    if (texture) counts.glTexturesGone++;
  });
}

// The engine's runtime thread waits for its threads' calls with Atomics.waitAsync.
function countWaitsAndMessages(scope, counts) {
  wrapMethod(scope.Atomics, "waitAsync", () => counts.waitAsyncs++);
  wrapMethod(scope, "postMessage", () => counts.messagesPosted++);
}

export function installCensus(scope = globalThis) {
  if (scope[CENSUS]) return scope[CENSUS];
  const counts = zeroCounts();
  countWorkers(scope, counts);
  countAudio(scope, counts);
  countUrlsAndBitmaps(scope, counts);
  countGpu(scope, counts);
  countCanvasesAndChannels(scope, counts);
  countWaitsAndMessages(scope, counts);
  scope[CENSUS] = counts;
  return counts;
}

export const censusOf = (scope = globalThis) => scope[CENSUS] ?? null;
