// The stream package's small recording as one that was published in format 6.

import { MemorySource } from "../../../../renderer/ts/stream/src/fetch/source.ts";
import type { Manifest } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { recording } from "../../../../renderer/ts/stream/src/testing/recording.ts";

const SILENCE = () => new Uint32Array(0);

/** 12 frames from FIRST on, with every track and the map's height files. */
export async function smallStream(changed: Partial<Manifest> = {}): Promise<MemorySource> {
  const source = recording(12, 4, undefined, SILENCE, undefined, { heightFiles: true });
  const replay = { id: "r", engineVersion: "e", gameVersion: "g", map: "m" };
  const manifest = { ...(await source.manifest()), tier: "full", replay, ...changed };
  return new MemorySource(manifest, source.files);
}
