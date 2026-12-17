// Typed arrays the decoder lets go of when a chunk ends (a chunk's per-unit
// tables grow with the unit ids it sees, by doubling), kept for the next chunk
// to take again instead of being left to the collector: a backing store is
// freed only when a major collection runs, so each chunk's tables would pile
// up beside the live ones. Bounded: beyond MAX_POOLED_BYTES arrays are dropped.
const MAX_POOLED_ARRAY_BYTES = 8 << 20;

type Pooled = Int32Array | Uint32Array | Uint8Array;
type Constructor<T extends Pooled> = { new (length: number): T; name: string };

export class ArrayPool {
  private readonly free = new Map<string, Pooled[]>();
  private readonly maxBytes: number;
  private freeBytes = 0;
  made = 0; // arrays made rather than reused (for tests and statistics)

  constructor(maxBytes = MAX_POOLED_ARRAY_BYTES) {
    this.maxBytes = maxBytes;
  }

  // A zeroed array of `length` elements.
  take<T extends Pooled>(type: Constructor<T>, length: number): T {
    const kept = this.free.get(key(type.name, length));
    const array = kept?.pop() as T | undefined;
    if (!array) {
      this.made++;
      return new type(length);
    }
    this.freeBytes -= array.byteLength;
    return array.fill(0) as T;
  }

  // Gives an array back; it must not be used afterwards.
  give(array: Pooled): void {
    if (array.length === 0 || this.freeBytes + array.byteLength > this.maxBytes) return;
    const k = key(array.constructor.name, array.length);
    const kept = this.free.get(k) ?? [];
    kept.push(array);
    this.free.set(k, kept);
    this.freeBytes += array.byteLength;
  }

  get pooledBytes(): number {
    return this.freeBytes;
  }
}

const key = (type: string, length: number) => `${type}:${length}`;

// Keeps nothing: what a coder uses where no pool is given.
export const UNPOOLED = new ArrayPool(0);
