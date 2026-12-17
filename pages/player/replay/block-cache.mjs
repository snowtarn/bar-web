// An LRU read-through block cache for the read-only mounts: zlib's gzread asks for 8 KiB at
// a time, and each WORKERFS read is a synchronous FileReaderSync call.

export function createBlockCache({ blockSize = 1 << 20, maxBlocks = 64 } = {}) {
  const blocks = new Map(); // key -> Uint8Array, in order of last use
  const stats = { hits: 0, misses: 0 };

  function block(key, index, fetchBlock) {
    const id = `${key}:${index}`;
    let bytes = blocks.get(id);
    if (bytes) {
      blocks.delete(id);
      stats.hits++;
    } else {
      bytes = fetchBlock(index * blockSize, (index + 1) * blockSize);
      stats.misses++;
      if (blocks.size >= maxBlocks) blocks.delete(blocks.keys().next().value);
    }
    blocks.set(id, bytes);
    return bytes;
  }

  function read(key, size, fetchBlock, buffer, offset, length, position) {
    const end = Math.min(size, position + length);
    let at = position;
    while (at < end) {
      const index = Math.floor(at / blockSize);
      const bytes = block(key, index, fetchBlock);
      const from = at - index * blockSize;
      const n = Math.min(end - at, bytes.length - from);
      buffer.set(bytes.subarray(from, from + n), offset + (at - position));
      at += n;
    }
    return Math.max(end - position, 0);
  }

  return { read, stats };
}
