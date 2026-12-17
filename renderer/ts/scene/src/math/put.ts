/** Writes a, b, c, d at out[at .. at + 4) (one vec4 of an instance). */
export function put(
  out: Float32Array,
  at: number,
  a: number,
  b: number,
  c: number,
  d: number,
): void {
  out[at] = a;
  out[at + 1] = b;
  out[at + 2] = c;
  out[at + 3] = d;
}
