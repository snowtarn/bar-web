// The sources that make a published recording's stream, and a fingerprint of them
// (recording.ts): the engine's patch series and the exporter and recorder compiled into
// it, the recorder's wasm build, and the record and encode commands, followed through
// their imports (the stored format's code included: a change
// there that keeps the format version can still change what is written).
import type { StoredFormat } from "./key.ts";
import { fingerprintOf, sourcesOf } from "./source-fingerprint.ts";

/** The commands of the steps that record and encode, by the stored format. */
export const ENCODER_ENTRIES = {
  6: ["tools/replay/src/record/cli/record.ts", "tools/replay/src/encode/cli/write.ts"],
  7: ["tools/replay/src/record/cli/record.ts", "tools/replay/src/encode/cli/write7.ts"],
} as const;

/** The engine side and the steps that run it, taken whole. */
export const RECORDER_SOURCES = [
  "engine/versions",
  "engine/RecoilModule.cmake",
  "engine/recoil",
  "engine/render-interface",
  "engine/recorder",
  "engine/wasm",
  "scripts/build-recorder.sh",
  "scripts/build-wasm.sh",
  "scripts/wasm-headless.sh",
  "tools/replay/package.json",
];

/** Every source file of the recording's makers, sorted, tests left out. */
export function recordingSources(repo: string, format: StoredFormat = 6): string[] {
  return sourcesOf(repo, [...ENCODER_ENTRIES[format]], RECORDER_SOURCES);
}

/** A hash of every recording source's path and bytes. */
export function recordingFingerprint(repo: string, format: StoredFormat = 6): string {
  return fingerprintOf(repo, recordingSources(repo, format));
}
