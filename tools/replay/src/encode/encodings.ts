// How a file compressed by a named compressor (compress.ts) is stored and served.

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
