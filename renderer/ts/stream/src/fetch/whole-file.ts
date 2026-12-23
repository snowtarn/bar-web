import type { ManifestFile } from "../format/manifest.ts";

/** Throws unless a file read is as long as the manifest says, where it does. */
export function checkWhole({ file, unpacked }: ManifestFile, read: Uint8Array): void {
  if (unpacked !== undefined && read.length !== unpacked)
    throw new Error(`${file}: ${read.length} bytes of ${unpacked}`);
}
