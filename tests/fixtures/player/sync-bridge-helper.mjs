// The helper thread of sync-bridge.test.mjs.
import { parentPort, workerData } from "node:worker_threads";
import { serve } from "../../../pages/player/replay/sync-bridge.mjs";

serve(
  workerData,
  (handler) => parentPort.on("message", handler),
  async ({ size, fail, afterMs = 0 }) => {
    if (fail)
      throw Object.assign(new Error(`${fail}: HTTP 404`), { file: fail, step: "downloading" });
    if (afterMs > 0) await new Promise((resolve) => setTimeout(resolve, afterMs));
    return Uint8Array.from({ length: size }, (_, i) => i % 251);
  },
);
