// The one place that tells the formats apart: each has readers of its own.
import { decodeHeader, type StreamStart } from "../format/header.ts";
import type { Manifest } from "../format/manifest.ts";
import { INDEX_VERSION, type Manifest7 } from "../format7/index-file.ts";
import { Format7Reader } from "../format7/recording-reader.ts";
import { readStart } from "../format7/start.ts";
import { Format6Reader } from "./format6-reader.ts";
import type { FormatReader, Reading } from "./reading.ts";

export interface Format {
  /** What the manifest's `header` file says, unpacked. */
  start(file: Uint8Array): StreamStart;
  reader(reading: Reading): FormatReader;
}

export function formatOf(manifest: Manifest): Format {
  if (manifest.formatVersion !== INDEX_VERSION)
    return { start: decodeHeader, reader: (reading) => new Format6Reader(reading) };
  const manifest7 = manifest as Manifest7;
  return {
    // what is learned after the start is in the chunks
    start: (file) => ({ ...readStart(file, manifest7.columns), tableChanges: [], defNames: [] }),
    reader: (reading) => new Format7Reader(reading, manifest7),
  };
}
