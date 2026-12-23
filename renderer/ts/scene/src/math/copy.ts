/**
 * Copies `count` numbers from from[at ..) to to[into ..). For a few numbers at a time: `set` of a
 * `subarray` makes a view for each call, which is garbage by the frame.
 */
export function copyFew<T extends Float32Array | Uint32Array>(
  from: T,
  at: number,
  to: T,
  into: number,
  count: number,
): void {
  for (let i = 0; i < count; i++) to[into + i] = from[at + i] as number;
}
