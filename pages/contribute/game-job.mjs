// One claimed game from its replay file to the sent package. What fails is a GameFailed, a Refused
// of the site, or the signal's reason.

import { encodeRecording } from "./encoder.mjs";
import { GameFailed } from "./game-failed.mjs";
import { recordGame, recordRequest } from "./recorder.mjs";
import { clearRecordings, newRecordingName } from "./recordings.mjs";
import { upload } from "./upload.mjs";

const WORK = { recordGame, encodeRecording, upload, clearRecordings };

async function fetchReplay(api, game, signal) {
  try {
    return await api.replayFile(game, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (error.code === "gone") throw error;
    throw new GameFailed("download", String(error));
  }
}

function checkSize(blob, { mostBytes }) {
  if (blob.size > mostBytes) throw new GameFailed("encode", `a package of ${blob.size} bytes`);
}

const secondsSince = (start) => Math.round((performance.now() - start) / 1000);

// Notes the seconds each step took, as the site takes them.
function stopwatch() {
  const seconds = {};
  const timed = async (name, work) => {
    const start = performance.now();
    const result = await work();
    seconds[name] = secondsSince(start);
    return result;
  };
  return { seconds, timed };
}

// `engine`: {manifest, source, origins}, where the worker finds the engine and the game.
// `onProgress` hears {stage, share}. Answers the seconds each step took.
export async function playGame({ api, game, engine, signal, onProgress }, work = WORK) {
  const { seconds, timed } = stopwatch();
  const record = newRecordingName();
  await work.clearRecordings();
  try {
    onProgress({ stage: "download" });
    const replayFile = await timed("download", () => fetchReplay(api, game, signal));
    const request = recordRequest({ game, replayFile, record, ...engine });
    const { checksums } = await timed("record", () =>
      work.recordGame(request, { signal, onProgress }),
    );
    const encoding = { record, replayFile, fileName: game.file, checksums };
    const file = await timed("encode", () =>
      work.encodeRecording(encoding, {
        signal,
        onProgress: (share) => onProgress({ stage: "encode", share }),
      }),
    );
    checkSize(file.blob, game);
    onProgress({ stage: "upload" });
    await timed("upload", () => work.upload(api, game.claim, file, { signal }));
    return seconds;
  } finally {
    await work.clearRecordings();
  }
}
