/** Test support: the bytes of ArrayBuffers a function makes (Node counts them, none freed before a collection). */
export function buffersMadeBy(fn: () => void): number {
  const before = process.memoryUsage().arrayBuffers;
  fn();
  return process.memoryUsage().arrayBuffers - before;
}
