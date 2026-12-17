// One tier's thread of tier-threads.ts: writes its tier from the raw recording
// on this thread and sends its manifest back.
import { parentPort, workerData } from "node:worker_threads";
import {
  type ReplayIdentity,
  type TierOutput,
  type WriteOptions,
  writeRecording,
} from "./write.ts";

const { out, o, replay } = workerData as {
  out: TierOutput;
  o: WriteOptions & { rawPath: string };
  replay: ReplayIdentity;
};
const manifest = await writeRecording(o.rawPath, out.outDir, { ...o, tier: out.tier }, replay);
parentPort?.postMessage(manifest);
