// The page side: starts the simulation worker, shows its progress as text and
// resolves with the worker's verified result, or {error}.

import { createLoading } from "../../../../pages/player/replay/loading.mjs";
import { trackError } from "../../../../pages/usage/track.mjs";
import { echoed } from "./live-echo.mjs";

const LOG_TAIL = 200;

// options: {replay: a BAR replay link or id, source: where its content comes from}
// (see sim-worker.mjs); without a replay, the manifest lists every file.
export function startReplay(manifestUrl, statusElement, options = {}) {
  const worker = new Worker(
    new URL("../../../../pages/player/replay/sim-worker.mjs", import.meta.url),
    {
      type: "module",
      name: "sim",
    },
  );
  const log = [];
  const phases = [];
  const loading = createLoading({
    show: (text) => {
      statusElement.textContent = text;
    },
  });
  return new Promise((resolve) => {
    const finish = (result) => {
      const keepLog = result.checksums !== undefined; // a dump run keeps the whole log
      resolve({
        ...result,
        phases,
        log: keepLog ? log : log.slice(-LOG_TAIL),
        logLines: log.length,
      });
      loading.stop();
      worker.terminate();
    };
    worker.onmessage = ({ data }) => {
      if (data.log) {
        log.push(...data.log);
        if (options.spectate) for (const line of data.log.filter(echoed)) console.info(line);
      }
      if (data.phase) phases.push({ phase: data.phase, atMs: Math.round(data.at) });
      loading.receive(data);
      if (data.done) finish(data.done);
      if (data.error) finish({ error: data.error, step: data.step, file: data.file });
    };
    worker.onerror = (event) => {
      trackError("worker", { message: event.message }, { worker: "sim" });
      loading.receive({ error: `worker error: ${event.message}` });
      finish({ error: `worker error: ${event.message}` });
    };
    worker.postMessage({ manifest: manifestUrl, ...options });
  });
}
