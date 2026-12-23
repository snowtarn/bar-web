// The compressors a recording's files can be stored with: Node's own zstd and Brotli. They
// compress on libuv's threads, not on the caller's, so no thread of ours is needed for it.
import { promisify } from "node:util";
import { brotliCompress, constants, zstdCompress } from "node:zlib";

const brotliAsync = promisify(brotliCompress);
const zstdAsync = promisify(zstdCompress);

export interface Compressor {
  name: string;
  compress(bytes: Uint8Array): Promise<Uint8Array>;
}

const zstd = (level: number): Compressor => ({
  name: `zstd-${level}`,
  compress: (bytes) =>
    zstdAsync(bytes, {
      params: {
        [constants.ZSTD_c_compressionLevel]: level,
        [constants.ZSTD_c_checksumFlag]: 0,
      },
    }),
});

const brotli = (quality: number): Compressor => ({
  name: `brotli-${quality}`,
  compress: (bytes) =>
    brotliAsync(bytes, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: quality,
        [constants.BROTLI_PARAM_LGWIN]: 24,
        [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
      },
    }),
});

/** The Content-Encoding of a file stored with a compressor. */
export function encodingOf(compressor: string): string {
  if (compressor.startsWith("brotli")) return "br";
  if (compressor.startsWith("zstd")) return "zstd";
  return "identity";
}

// Files carry their Content-Encoding as an extension, as precompressed files
// usually do; a server (or the storage's metadata) sends it with them.
const SUFFIX: Record<string, string> = { br: ".br", zstd: ".zst", identity: "" };

/** The extension of a file stored with `encoding` (br, zstd or identity). */
export function suffixOf(encoding: string): string {
  const suffix = SUFFIX[encoding];
  if (suffix === undefined) throw new Error(`no such encoding ${encoding}`);
  return suffix;
}

export const NONE: Compressor = { name: "none", compress: async (bytes) => bytes };

export const COMPRESSORS: Compressor[] = [
  NONE,
  zstd(3),
  zstd(9),
  zstd(19),
  brotli(5),
  brotli(9),
  brotli(10),
  brotli(11),
];

export function compressorNamed(name: string): Compressor {
  const found = COMPRESSORS.find((c) => c.name === name);
  if (!found)
    throw new Error(`no compressor ${name} (${COMPRESSORS.map((c) => c.name).join(", ")})`);
  return found;
}
