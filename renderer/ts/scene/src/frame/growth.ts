// Arrays that start small and grow geometrically. Every per-unit, per-feature
// and per-projectile array of the renderer is sized in slots (one unit, one
// feature, one projectile), and the frame builder makes room for what a frame
// holds before it uses the frame, so that growth happens between frames and a
// long game reallocates a handful of times.

/** The slots every array starts with. */
export const MIN_SLOTS = 256;

/** Anything with room for a number of slots that can be made larger. */
export interface Growable {
  /** Makes room for at least `slots` slots (the contents are kept). */
  reserve(slots: number): void;
}

type TypedArray =
  | Int8Array
  | Uint8Array
  | Uint16Array
  | Int32Array
  | Uint32Array
  | Float32Array
  | Float64Array;

/** The slots to hold `needed` when there is room for `have`: `have` doubled until it is enough. */
export function grownSlots(have: number, needed: number): number {
  let slots = Math.max(have, MIN_SLOTS);
  while (slots < needed) slots *= 2;
  return slots;
}

/**
 * `array` if it holds `slots` slots of `perSlot` elements, else a larger copy
 * (the contents kept, the new tail zero or `fill`). An array that is replaced
 * makes garbage once, which is why the growth is geometric.
 */
export function grown<T extends TypedArray>(
  array: T,
  slots: number,
  perSlot = 1,
  fill?: number,
): T {
  const have = array.length / perSlot;
  if (have >= slots) return array;
  const larger = new (array.constructor as new (length: number) => T)(
    grownSlots(have, slots) * perSlot,
  );
  larger.set(array);
  if (fill !== undefined) larger.fill(fill, array.length);
  return larger;
}

/** The slots of an array that holds `perSlot` elements in each. */
export function slotsOf(array: TypedArray, perSlot = 1): number {
  return array.length / perSlot;
}

/** One more than the largest of the first `count` values (0 for none). */
export function limitOf(values: ArrayLike<number>, count: number): number {
  let largest = -1;
  for (let i = 0; i < count; i++)
    if ((values[i] as number) > largest) largest = values[i] as number;
  return largest + 1;
}
