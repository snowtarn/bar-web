// How many threads the engine's pool uses. WorkerThreadCount counts the main thread (1 is no
// workers); the engine's own -1 means every logical core in a wasm build, with one sync and one
// async worker per thread beyond the first.
//   workers=N      a whole number from 1
//   workers=auto   defaultWorkerCount
// A manifest's WorkerThreadCount (browser-replay.sh --setting) is kept unless N is given.

import { countOf, rememberedWorkers } from "../../shared/thread-setting.mjs";

const WORKER_KEY = "WorkerThreadCount";

// On 12 logical cores, 4 threads cost nothing measurable against 12, and fewer leave room for
// the renderer and the page.
const MAX_DEFAULT_WORKERS = 4;

export function defaultWorkerCount(cores) {
  return Math.max(1, Math.min(cores, MAX_DEFAULT_WORKERS));
}

// The address's count, else the one remembered on this device (shared/thread-setting.mjs), else undefined for the
// page's rule. A bad address throws; a bad remembered value counts as absent.
export function workersFromParams(params, storage) {
  const text = params.get("workers");
  if (text === null) return rememberedWorkers(storage);
  const count = countOf(text);
  if (count === null) throw new Error(`workers=${text} is not a whole number from 1 or auto`);
  return count;
}

export function workerSettings({ requested, manifestSettings = {}, cores }) {
  if (requested !== undefined) return { [WORKER_KEY]: String(requested) };
  if (WORKER_KEY in manifestSettings) return {};
  return { [WORKER_KEY]: String(defaultWorkerCount(cores)) };
}
