// What the page (main thread) can do, each answer from running the thing.
import { compileFile, probeWasm } from "./wasm-probes.mjs";

async function attempt(fn) {
  try {
    return await fn();
  } catch (error) {
    return { ok: false, error: `${error.name}: ${error.message}` };
  }
}

async function probeWebGpu() {
  if (!("gpu" in navigator)) return { ok: false, error: "navigator.gpu is missing" };
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return { ok: false, error: "requestAdapter() gave null" };
  const device = await adapter.requestDevice();
  device.destroy();
  return { ok: true };
}

// A shared memory the page itself can allocate (needs cross-origin isolation).
function probeSharedArrayBuffer() {
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true });
  return { ok: memory.buffer instanceof SharedArrayBuffer };
}

// 64-bit memory through the JS API: index "i64", sizes as BigInt.
function probeMemory64Api() {
  const memory = new WebAssembly.Memory({ initial: 1n, maximum: 2n, address: "i64" });
  return { ok: memory.buffer.byteLength === 65536 };
}

function probeFolderPicker() {
  return { ok: typeof window.showDirectoryPicker === "function" };
}

// <input type=file webkitdirectory>: choose a whole folder (the fallback for the picker).
function probeDirectoryInput() {
  return { ok: "webkitdirectory" in document.createElement("input") };
}

// A dropped folder as a directory handle, which a drop onto the page can give.
function probeDropHandle() {
  return { ok: typeof DataTransferItem?.prototype?.getAsFileSystemHandle === "function" };
}

// What the browser lets this origin keep (OPFS counts against it).
async function probeStorageQuota() {
  const { quota, usage } = await navigator.storage.estimate();
  return { ok: true, quotaBytes: quota, usageBytes: usage };
}

function probeOpfsApi() {
  return { ok: typeof navigator.storage?.getDirectory === "function" };
}

export async function probePage(wasmUrl) {
  const probes = {
    crossOriginIsolated: () => ({ ok: crossOriginIsolated }),
    sharedArrayBuffer: probeSharedArrayBuffer,
    memory64Api: probeMemory64Api,
    opfsApi: probeOpfsApi,
    folderPicker: probeFolderPicker,
    directoryInput: probeDirectoryInput,
    dropHandle: probeDropHandle,
    storageQuota: probeStorageQuota,
    webGpu: probeWebGpu,
  };
  const result = { userAgent: navigator.userAgent, wasm: probeWasm() };
  for (const [name, probe] of Object.entries(probes)) result[name] = await attempt(probe);
  if (wasmUrl) result.engineWasm = await compileFile(wasmUrl);
  return result;
}
