import type { ColumnFile } from "../format/manifest.ts";

/** Throws unless a file read is as long as the manifest says. */
export function checkWhole({ file, unpacked }: ColumnFile, read: Uint8Array): void {
  if (read.length !== unpacked) throw new Error(`${file}: ${read.length} bytes of ${unpacked}`);
}
