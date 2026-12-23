// A recording's output directory read from disk, each file decoded as a
// browser would decode its Content-Encoding; a chunk streamed as it is read.
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";
import {
  brotliDecompressSync,
  createBrotliDecompress,
  createZstdDecompress,
  zstdDecompressSync,
} from "node:zlib";
import type { Source } from "../../../../renderer/ts/stream/src/fetch/source.ts";
import type { Manifest } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { readManifest } from "../../../../renderer/ts/stream/src/format/read-manifest.ts";

export class FileSource implements Source {
  private readonly dir: string;
  private encoding = "identity";
  bytesRead = 0;

  constructor(dir: string) {
    this.dir = dir;
  }

  async manifest(): Promise<Manifest> {
    const manifest = readManifest(await readFile(join(this.dir, "manifest.json"), "utf8"));
    this.encoding = manifest.encoding;
    return manifest;
  }

  async file(name: string): Promise<Uint8Array> {
    const bytes = await readFile(join(this.dir, name));
    this.bytesRead += bytes.length;
    if (this.encoding === "br") return brotliDecompressSync(bytes);
    if (this.encoding === "zstd") return zstdDecompressSync(bytes);
    return bytes;
  }

  stream(name: string): AsyncIterator<Uint8Array> {
    const file = createReadStream(join(this.dir, name));
    file.on("data", (piece) => {
      this.bytesRead += piece.length;
    });
    const decoded: Readable =
      this.encoding === "br"
        ? file.pipe(createBrotliDecompress())
        : this.encoding === "zstd"
          ? file.pipe(createZstdDecompress())
          : file;
    return decoded[Symbol.asyncIterator]() as AsyncIterator<Uint8Array>;
  }
}
