// MD5 (RFC 1321), streaming. The pool names each file by the MD5 of its content,
// and WebCrypto has no MD5, so a stored pool file is checked with this one.

import { createBlockHash } from "./block-hash.mjs";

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

export const createMd5 = () =>
  createBlockHash({
    state: Int32Array.of(0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476),
    processBlock,
    littleEndian: true,
  });
