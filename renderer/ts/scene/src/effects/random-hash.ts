// Repeatable random numbers for effects: a hash of a few integers, so that a
// picture drawn twice (a check, a golden) is the same.

/** A 32-bit integer hash (lowbias32). */
export function hash(n: number): number {
  let x = n >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

/** A hash as a number in [0, 1). */
export function unit(h: number): number {
  return h / 4294967296;
}
