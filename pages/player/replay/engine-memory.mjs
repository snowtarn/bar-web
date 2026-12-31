// The memory of a 64-bit engine that has to stay `small`. The engine declares 16 GB at most (its wasm's
// MAXIMUM_MEMORY), and WebKit reserves that much address space in one piece, which iOS refuses.
// A phone never holds more than 4 GB of engine, so there the page makes the memory itself, with
// that maximum: a memory may declare less than the wasm allows, never more. So it does on a computer
// whose browser could not be checked above 4 GiB (wide-memory.mjs).

import { WASM64 } from "../../ui/engine-support.mjs";

const PAGE_BYTES = 65536;
// The engine's INITIAL_MEMORY (RecoilWasm.cmake): the wasm takes no memory that starts smaller.
const INITIAL_BYTES = 128 * 1024 * 1024;
const SMALL_MAXIMUM_BYTES = 4 * 1024 * 1024 * 1024;
const MAXIMUM_BYTES = 16 * 1024 * 1024 * 1024;

const pages = (bytes) => BigInt(bytes / PAGE_BYTES);

// The most memory that an engine declares, in bytes.
export function maximumBytes({ arch, small }) {
  if (arch !== WASM64 || small) return SMALL_MAXIMUM_BYTES; // as much as 32 bits can address
  return MAXIMUM_BYTES;
}

// Emscripten's setting for it; none where the engine makes its own memory.
export function engineMemory({ arch, small }, Memory = globalThis.WebAssembly.Memory) {
  if (arch !== WASM64 || !small) return {};
  return {
    wasmMemory: new Memory({
      initial: pages(INITIAL_BYTES),
      maximum: pages(SMALL_MAXIMUM_BYTES),
      shared: true,
      address: "i64",
    }),
  };
}
