// A raw recording encoded in a worker of its own, which is gone with its memory afterwards.

import { sturdyWorker } from "../player/replay/sturdy-worker.mjs";
import { GameFailed } from "./game-failed.mjs";
import { workerRun } from "./worker-run.mjs";

const makeEncoder = () =>
  sturdyWorker(
    () =>
      new Worker(new URL("./encode-worker.mjs", import.meta.url), {
        type: "module",
        name: "encode",
      }),
  );

// `onProgress` hears the share done, 0 to 1. Answers {blob, sha256}.
export function encodeRecording(request, { signal, onProgress, makeWorker = makeEncoder }) {
  return workerRun(makeWorker, request, {
    signal,
    onMessage: ({ read, of }) => of > 0 && onProgress(read / of),
    failure: (message) => new GameFailed("encode", message.error),
  });
}
