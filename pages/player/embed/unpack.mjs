// A file as the page around hands it over: unpacked already, or as it is stored (gzip, Brotli). What
// it unpacks to is counted as it comes: a few kilobytes can be made to unpack to any size.

export const MAX_FILE_BYTES = 1 << 28;
export const MAX_JSON_BYTES = 1 << 26;

const limitOf = (name) => (name.endsWith(".json") ? MAX_JSON_BYTES : MAX_FILE_BYTES);

class TooLarge extends Error {}

async function collected(stream, limit) {
  const pieces = [];
  let size = 0;
  for await (const piece of stream) {
    size += piece.length;
    if (size > limit) throw new TooLarge(`more than ${limit} bytes once it is unpacked`);
    pieces.push(piece);
  }
  return new Uint8Array(await new Blob(pieces).arrayBuffer());
}

const through = (format, bytes, limit) =>
  collected(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)), limit);

const isGzip = (bytes) => bytes[0] === 0x1f && bytes[1] === 0x8b;

const canUnpack = (format) => {
  try {
    return Boolean(new DecompressionStream(format));
  } catch {
    return false;
  }
};

// Brotli has no mark to know it by: what does not unpack as a whole was no Brotli, or is damaged.
async function withoutBrotli(bytes, limit) {
  if (!canUnpack("brotli")) return bytes;
  try {
    return await through("brotli", bytes, limit);
  } catch (error) {
    if (error instanceof TooLarge) throw error;
    return bytes;
  }
}

/** The file's own bytes. */
export async function unpacked(name, buffer) {
  const limit = limitOf(name);
  const bytes = new Uint8Array(buffer);
  if (bytes.length > limit) throw new TooLarge(`more than ${limit} bytes`);
  if (isGzip(bytes)) return through("gzip", bytes, limit);
  return name.endsWith(".br") ? withoutBrotli(bytes, limit) : bytes;
}
