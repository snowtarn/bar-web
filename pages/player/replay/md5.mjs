// MD5 (RFC 1321), streaming. The pool names each file by the MD5 of its content,
// and WebCrypto has no MD5, so a stored pool file is checked with this one.

const ROUND_SHIFTS = [
  [7, 12, 17, 22],
  [5, 9, 14, 20],
  [4, 11, 16, 23],
  [6, 10, 15, 21],
];
const SHIFTS = Array.from({ length: 64 }, (_, i) => ROUND_SHIFTS[i >> 4][i % 4]);
const K = Int32Array.from({ length: 64 }, (_, i) =>
  Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32),
);
const BLOCK = 64;

// The index of the 32-bit word of the block that step i of the 64 uses.
function wordIndex(i) {
  if (i < 16) return i;
  if (i < 32) return (5 * i + 1) % 16;
  if (i < 48) return (3 * i + 5) % 16;
  return (7 * i) % 16;
}
const WORD = Uint8Array.from({ length: 64 }, (_, i) => wordIndex(i));
const SHIFT_TABLE = Uint8Array.from(SHIFTS);

function processBlock(state, w) {
  let a = state[0];
  let b = state[1];
  let c = state[2];
  let d = state[3];
  for (let i = 0; i < 64; i++) {
    let f;
    if (i < 16) f = (b & c) | (~b & d);
    else if (i < 32) f = (d & b) | (~d & c);
    else if (i < 48) f = b ^ c ^ d;
    else f = c ^ (b | ~d);
    const sum = (a + f + K[i] + w[WORD[i]]) | 0;
    const s = SHIFT_TABLE[i];
    a = d;
    d = c;
    c = b;
    b = (b + ((sum << s) | (sum >>> (32 - s)))) | 0;
  }
  state[0] = (state[0] + a) | 0;
  state[1] = (state[1] + b) | 0;
  state[2] = (state[2] + c) | 0;
  state[3] = (state[3] + d) | 0;
}

export function createMd5() {
  const state = Int32Array.of(0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476);
  const pending = new Uint8Array(BLOCK);
  const words = new Int32Array(16);
  const wordBytes = new Uint8Array(words.buffer);
  let filled = 0;
  let length = 0;

  const consume = (bytes, at) => {
    wordBytes.set(bytes.subarray(at, at + BLOCK));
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

  // The padding: a 1 bit, zeros, then the length in bits as 64 bits, little-endian.
  function padding() {
    const tail = new Uint8Array(filled < 56 ? 64 - filled : 128 - filled);
    tail[0] = 0x80;
    const view = new DataView(tail.buffer);
    view.setUint32(tail.length - 8, (length * 8) >>> 0, true);
    view.setUint32(tail.length - 4, Math.floor((length * 8) / 2 ** 32), true);
    return tail;
  }

  function digest() {
    feed(padding());
    return Array.from(new Uint8Array(state.buffer), (b) => b.toString(16).padStart(2, "0")).join(
      "",
    );
  }

  return { update, digest };
}
