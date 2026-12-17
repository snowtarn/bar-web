// Several tiers written at once, one thread each (tier-thread.ts): each thread reads the raw
// recording itself and writes its tier as writeRecording does alone, so the bytes are the
// same. A second decompression of the file costs less memory than frames queued for the
// threads. Each thread's heap (HEAP_MB) and young generation (YOUNG_MB) are capped: a tier's
// encoder holds about 100 MB, and uncapped the collector lets a heap grow to gigabytes.
import { Worker } from "node:worker_threads";
import type { Manifest } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import type { ReplayIdentity, TierOutput, WriteOptions } from "./write.ts";

export const HEAP_MB = 768;
export const YOUNG_MB = 16;

function writeInThread(out: TierOutput, o: WriteOptions, replay: ReplayIdentity) {
  const worker = new Worker(new URL("./tier-thread.ts", import.meta.url), {
    workerData: { out, o, replay },
    resourceLimits: { maxOldGenerationSizeMb: HEAP_MB, maxYoungGenerationSizeMb: YOUNG_MB },
  });
  return new Promise<Manifest>((resolve, reject) => {
    worker.on("message", (manifest: Manifest) => resolve(manifest));
    worker.on("error", reject);
    worker.on("exit", (code) => reject(new Error(`tier ${out.tier}: thread ended (${code})`)));
  });
}

export async function writeInTierThreads(
  rawPath: string,
  outputs: TierOutput[],
  o: WriteOptions,
  replay: ReplayIdentity,
): Promise<Manifest[]> {
  const options = { ...o, rawPath };
  return Promise.all(outputs.map((out) => writeInThread(out, options, replay)));
}
