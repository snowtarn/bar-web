// Brings a snapshot (snapshot/find.mjs bringSnapshot) in a worker that ends with it. The browser keeps a copy of
// all that a stream delivers until it next collects garbage: over 100 MB, which would stay in the
// simulation's worker until some seconds after the map is up. With the reader it goes at once.

import { sturdyWorker } from "./sturdy-worker.mjs";

const makeReader = () =>
  sturdyWorker(
    () =>
      new Worker(new URL("./snapshot-worker.mjs", import.meta.url), {
        type: "module",
        name: "snapshot",
      }),
  );

function answerOf(reader, { line, signal, onRead }) {
  return new Promise((resolve, reject) => {
    const end = () => reject(new Error("the snapshot is no longer wanted"));
    if (signal?.aborted) end();
    signal?.addEventListener("abort", end, { once: true });
    reader.onerror = (event) => {
      event.preventDefault();
      reject(new Error(`the snapshot's reader failed: ${event.message ?? "it did not load"}`));
    };
    reader.onmessage = ({ data: { came, all, snapshot, failure } }) => {
      line.heard();
      if (snapshot) resolve(snapshot);
      else if (failure) reject(new Error(failure));
      else if (came !== undefined) onRead(came, all);
    };
  });
}

// `wanted`: snapshotFor's snapshot. null, and onFailure(error), where it cannot be had. onRead(came, all)
// hears the bytes of its download.
export async function readSnapshotApart(
  wanted,
  onFailure,
  { small = false, line, signal, onRead = () => {}, makeWorker = makeReader },
) {
  const reader = makeWorker();
  const leave = line.enter();
  try {
    const answer = answerOf(reader, { line, signal, onRead });
    reader.postMessage({ wanted, small });
    return await line.within(answer);
  } catch (error) {
    onFailure(error);
    return null;
  } finally {
    leave();
    reader.terminate();
  }
}
