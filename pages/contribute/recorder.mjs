// A game recorded by the engine in the simulation worker (player/replay/sim-worker.mjs): with one
// thread, into a file of the page's private file system.

import { archiveStem } from "../player/data/replay-info.mjs";
import { sturdyWorker } from "../player/replay/sturdy-worker.mjs";
import { failureOf, GameFailed } from "./game-failed.mjs";
import { Silent } from "./watchdog.mjs";
import { workerRun } from "./worker-run.mjs";

const TRIES = 3; // a download that stands still goes on in a new worker, which keeps what came

const makeSimWorker = () =>
  sturdyWorker(
    () =>
      new Worker(new URL("../player/replay/sim-worker.mjs", import.meta.url), {
        type: "module",
        name: "sim",
      }),
  );

// The replay's details as the worker wants them (player/replay/replay-link.mjs).
const infoOf = ({ id, file, engine, game, map }) => ({
  id,
  fileName: file,
  engineVersion: engine,
  gameVersion: game,
  map: { name: map, fileName: archiveStem(map) },
});

export const recordRequest = ({ game, replayFile, record, manifest, source, origins }) => ({
  replay: game.id,
  info: infoOf(game),
  replayFile,
  record,
  manifest,
  source,
  origins,
  workers: 1,
});

// A usual first download. The bytes to come are told batch by batch, so that the first ones
// would make a whole.
const USUAL_DOWNLOAD = 200e6;

const sumOf = (batches, key) => [...batches.values()].reduce((sum, batch) => sum + batch[key], 0);

// What came so far, over all the batches the worker downloads side by side.
function downloaded(batches, progress) {
  batches.set(progress.batch, progress);
  const bytes = sumOf(batches, "receivedBytes");
  const planned = Math.max(USUAL_DOWNLOAD, sumOf(batches, "plannedBytes"));
  return { stage: "download", share: Math.min(1, bytes / planned), bytes };
}

function simulated({ frame, lastFrame, desync }) {
  if (desync !== undefined) throw new GameFailed("desync", `out of step at frame ${desync}`);
  return frame > 0 ? { stage: "record", share: Math.min(1, frame / lastFrame) } : { stage: "load" };
}

// Hears the worker's messages and tells `onProgress` {stage, share, bytes} (progress.mjs). Throws for a game
// that went out of step.
export function stageTeller(onProgress) {
  const batches = new Map();
  return ({ progress }) => {
    if (progress?.phase === "simulate") onProgress(simulated(progress));
    if (progress?.phase === "download" && progress.plannedBytes > 0)
      onProgress(downloaded(batches, progress));
  };
}

// The worker's result as {checksums, bytes, sha256}: a recording of the very game, or an error.
export function checkedRecording({ refused, sync, exit, recorded, error }) {
  if (refused || exit.code !== 0) throw failureOf({ error });
  if (!sync.ok) throw new GameFailed("desync", error);
  return recorded;
}

async function recordOnce(request, { signal, onProgress, makeWorker }) {
  const result = await workerRun(makeWorker, request, {
    signal,
    onMessage: stageTeller(onProgress),
    failure: failureOf,
  });
  return checkedRecording(result);
}

const mayGoBetterAgain = (error) => error instanceof Silent || error.reason === "download";

export async function recordGame(request, { makeWorker = makeSimWorker, ...options }) {
  for (let tried = 1; ; tried++) {
    try {
      return await recordOnce(request, { makeWorker, ...options });
    } catch (error) {
      if (tried === TRIES || !mayGoBetterAgain(error)) throw error;
    }
  }
}
