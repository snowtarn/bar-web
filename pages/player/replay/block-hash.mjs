// What MD5 and SHA-256 share (md5.mjs, sha256.mjs): bytes that come piece by piece, taken in blocks
// of 64, the padding at the end and the digest as hex. They differ in the order of a word's bytes.

const BLOCK = 64;
const WORDS = BLOCK / 4;

// `processBlock(state, words)` takes a block's 16 words into `state`, 32-bit words.
export function createBlockHash({ state, processBlock, littleEndian }) {
  const pending = new Uint8Array(BLOCK);
  const words = new Int32Array(WORDS);
  let filled = 0;
  let length = 0;

  const consume = (bytes, at) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset + at, BLOCK);
    for (let i = 0; i < WORDS; i++) words[i] = view.getInt32(i * 4, littleEndian);
    processBlock(state, words);
  };

  function feed(bytes) {
    let at = 0;
    if (filled > 0) {
      const take = Math.min(BLOCK - filled, bytes.length);
      pending.set(bytes.subarray(0, take), filled);
      filled += take;
      at = take;
      if (filled < BLOCK) return;
      consume(pending, 0);
      filled = 0;
    }
    for (; at + BLOCK <= bytes.length; at += BLOCK) consume(bytes, at);
    pending.set(bytes.subarray(at), 0);
    filled = bytes.length - at;
  }

  function update(bytes) {
    length += bytes.length;
    feed(bytes);
  }

  // A 1 bit, zeros, then the length in bits as 64 bits.
  function padding() {
    const tail = new Uint8Array(filled < 56 ? BLOCK - filled : 2 * BLOCK - filled);
    tail[0] = 0x80;
    const view = new DataView(tail.buffer);
    const [low, high] = [(length * 8) >>> 0, Math.floor((length * 8) / 2 ** 32)];
    view.setUint32(tail.length - 8, littleEndian ? low : high, littleEndian);
    view.setUint32(tail.length - 4, littleEndian ? high : low, littleEndian);
    return tail;
  }

  function digest() {
    feed(padding());
    const view = new DataView(new ArrayBuffer(state.length * 4));
    state.forEach((word, i) => {
      view.setInt32(i * 4, word, littleEndian);
    });
    return Array.from(new Uint8Array(view.buffer), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  return { update, digest };
}
