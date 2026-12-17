// The piece transforms the model shader reads: per piece, its model-space
// transform at the previous and at the current simulation frame (8 floats each,
// see pieces.ts), which the shader interpolates. Units and the rest poses of
// unit definitions get ranges of pieces; a CPU copy is written and only the
// pages that changed are uploaded (by the backend: passes/palette.ts on WebGPU).
import { TRANSFORM_FLOATS } from "./pieces.ts";

/** Floats per piece: the previous transform, then the current one. */
export const PALETTE_FLOATS = 2 * TRANSFORM_FLOATS;
const PAGE_PIECES = 64;
const INITIAL_PIECES = 1 << 14;

/** The CPU side: ranges of pieces, their transforms, and which pages changed. */
export class PaletteStore {
  data: Float32Array;
  private dirty: Uint8Array;
  private next = 0;
  private readonly freed = new Map<number, number[]>();
  grown = false; // since the last upload

  constructor(pieces = INITIAL_PIECES) {
    this.data = new Float32Array(pieces * PALETTE_FLOATS);
    this.dirty = new Uint8Array(Math.ceil(pieces / PAGE_PIECES));
  }

  get capacity(): number {
    return this.data.length / PALETTE_FLOATS;
  }

  /** Pieces handed out and not freed, plus the free ones below the highest handed out. */
  get used(): number {
    return this.next;
  }

  /** The first piece of a new range of `count` pieces. */
  allocate(count: number): number {
    const reused = this.freed.get(count)?.pop();
    if (reused !== undefined) return reused;
    const first = this.next;
    this.next += count;
    if (this.next > this.capacity) this.grow(this.next);
    return first;
  }

  free(first: number, count: number): void {
    const list = this.freed.get(count);
    if (list) list.push(first);
    else this.freed.set(count, [first]);
  }

  /** Pieces first .. first + count changed. */
  touch(first: number, count: number): void {
    const last = Math.floor((first + Math.max(1, count) - 1) / PAGE_PIECES);
    for (let page = Math.floor(first / PAGE_PIECES); page <= last; page++) this.dirty[page] = 1;
  }

  /** Calls `upload(firstPiece, pieceCount)` for each run of changed pages, and forgets them. */
  takeDirty(upload: (first: number, count: number) => void): void {
    const pages = Math.ceil(this.next / PAGE_PIECES);
    let start = -1;
    for (let page = 0; page <= pages; page++) {
      const isDirty = page < pages && this.dirty[page] === 1;
      if (isDirty && start < 0) start = page;
      if (!isDirty && start >= 0) {
        const first = start * PAGE_PIECES;
        upload(first, Math.min(page * PAGE_PIECES, this.next) - first);
        start = -1;
      }
      if (page < pages) this.dirty[page] = 0;
    }
  }

  private grow(pieces: number): void {
    let capacity = this.capacity;
    while (capacity < pieces) capacity *= 2;
    const data = new Float32Array(capacity * PALETTE_FLOATS);
    data.set(this.data);
    this.data = data;
    const dirty = new Uint8Array(Math.ceil(capacity / PAGE_PIECES));
    dirty.set(this.dirty);
    this.dirty = dirty;
    this.grown = true;
  }
}
