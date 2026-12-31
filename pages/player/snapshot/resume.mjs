// Starts an engine from a snapshot (take.mjs) in place of a load.

import { WASM64 } from "../../ui/engine-support.mjs";
import { maximumBytes } from "../replay/engine-memory.mjs";
import { createLine } from "../replay/line.mjs";
import { openStreams, putFiles } from "./files.mjs";
import { readImage } from "./image.mjs";
import { until } from "./until.mjs";

const UI_TIMEOUT_MS = 60_000;
const PAGE_BYTES = 65536;

// As the engine declares its memory, with the snapshot's size. device: {arch, small} (replay/engine-memory.mjs).
export function snapshotMemory(memoryBytes, device, Memory = globalThis.WebAssembly.Memory) {
  const wide = device.arch === WASM64;
  const pages = (bytes) => (wide ? BigInt(bytes / PAGE_BYTES) : bytes / PAGE_BYTES);
  return new Memory({
    initial: pages(memoryBytes),
    maximum: pages(maximumBytes(device)),
    shared: true,
    ...(wide ? { address: "i64" } : {}),
  });
}

// {memory, state} from an image's stream. `accept(head)` throws for an image that is not wanted,
// before the rest of it is read.
export async function readSnapshot(stream, device, { accept = () => {}, ...reading } = {}) {
  let memory;
  const makeMemory = (head) => {
    accept(head);
    memory = snapshotMemory(head.memoryBytes, device);
    return new Uint8Array(memory.buffer);
  };
  const state = await readImage(stream, makeMemory, reading);
  return { memory, state };
}

// `body`, which fails once the line has been silent for too long (replay/line.mjs).
function onLine(body, line) {
  const reader = body.getReader();
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await line.within(reader.read());
      line.heard();
      if (done) controller.close();
      else controller.enqueue(value);
    },
  });
}

// The download ends as soon as the snapshot turns out not to be usable, or by `signal`.
export async function fetchSnapshot(url, device, options = {}) {
  const { fetchFn = fetch, line = createLine(), signal, ...reading } = options;
  const control = new AbortController();
  if (signal?.aborted) control.abort();
  signal?.addEventListener("abort", () => control.abort(), { signal: control.signal });
  const leave = line.enter();
  try {
    const response = await line.within(fetchFn(url, { signal: control.signal }));
    if (!response.ok) throw new Error(`the snapshot ${url}: ${response.status}`);
    return await readSnapshot(onLine(response.body, line), device, reading);
  } finally {
    control.abort(); // nothing is left of a download that was read to its end
    leave();
  }
}

// The Emscripten settings of such a start.
export const snapshotConfig = ({ memory }) => ({ wasmMemory: memory, noInitialRun: true });

// In the module's preRun, after the read-only mounts.
export function resumeFrom({ state }, module, threads) {
  putFiles(module.FS, state);
  module.resumeSnapshot(threads, () => openStreams(module.FS, state.streams));
}

// The game's LuaUI is loaded before the game runs on.
export const gameGoesOn = (module) =>
  until(() => module._recoil_snapshot_running() !== 0, "the game's LuaUI", UI_TIMEOUT_MS);
