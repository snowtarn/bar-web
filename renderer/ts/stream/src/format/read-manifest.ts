// A recording's manifest.json as the player works with it, whatever the recording's format.
import { INDEX_VERSION, type Index, manifestOf } from "../format7/index-file.ts";
import type { Manifest } from "./manifest.ts";

export function readManifest(json: string): Manifest {
  const manifest = JSON.parse(json) as Manifest | Index;
  return manifest.formatVersion === INDEX_VERSION
    ? manifestOf(manifest as Index)
    : (manifest as Manifest);
}
