// The helper thread of sync-bridge.test.mjs.
import { parentPort, workerData } from "node:worker_threads";
import { serve } from "../../../pages/player/replay/sync-bridge.mjs";

serve(
  workerData,
  (handler) => parentPort.on("message", handler),
  async ({ size, fail }) => {
    if (fail)
      throw Object.assign(new Error(`${fail}: HTTP 404`), { file: fail, step: "downloading" });
    return Uint8Array.from({ length: size }, (_, i) => i % 251);
  },
);
