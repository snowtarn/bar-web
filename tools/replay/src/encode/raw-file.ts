// The recorder's raw file on disk (raw.ts), whole or still being recorded.
import { createReadStream } from "node:fs";
import { pipeline, Readable, type Transform } from "node:stream";
import { createGunzip, createZstdDecompress } from "node:zlib";
import { LAYOUT_VERSION } from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { followFile, markersOf } from "./follow.ts";
import { type RawHeader, readRaw } from "./raw.ts";

// `file` through `decompress`, joined so that an error in either, or a reader that stops
// early, ends both (and closes the file).
function decompressed(file: Readable, decompress: Transform): Transform {
  return pipeline(file, decompress, () => {});
}

// The decompressor a raw file's name asks for: ".zst" or ".gz"; none for a plain file.
function decompressorOf(path: string): Transform | null {
  if (path.endsWith(".zst")) return createZstdDecompress();
  if (path.endsWith(".gz")) return createGunzip({ chunkSize: 1 << 20 });
  return null;
}

// The raw file's byte stream, decompressed on the way.
// `follow`: the file is still being recorded; read on until it is finished (follow.ts). When
// the reader stops early, closing the decompressor stops the following (the stream reading
// ahead would otherwise wait for bytes that may never come).
export function rawFileStream(path: string, follow = false): AsyncIterable<Uint8Array> {
  const decompress = decompressorOf(path);
  if (!follow) {
    const file = createReadStream(path, { highWaterMark: 1 << 22 });
    return decompress ? decompressed(file, decompress) : file;
  }
  const stop = new AbortController();
  const chunks = followFile(path, markersOf(path), undefined, stop.signal);
  if (!decompress) return chunks;
  const out = decompressed(Readable.from(chunks, { objectMode: false }), decompress);
  out.once("close", () => stop.abort());
  return out;
}

/** The raw recording's header, reading only its first bytes. */
export async function readRawHeader(path: string): Promise<RawHeader> {
  const records = readRaw(rawFileStream(path));
  const { value } = await records.next();
  await records.return(undefined);
  if (!value || !("rawVersion" in value)) throw new Error(`${path}: no raw recording header`);
  return value;
}

/** Fails unless the raw recording is of the render interface version this repository reads. */
export async function checkRawFile(path: string): Promise<void> {
  const got = (await readRawHeader(path)).interfaceVersion;
  if (got !== LAYOUT_VERSION)
    throw new Error(
      `${path} is a recording of render interface version ${got}; this repository reads version ${LAYOUT_VERSION} (record it with a version ${LAYOUT_VERSION} build)`,
    );
}
