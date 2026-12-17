// For benchmarks on a dump (a block with one frame and no engine): makes the
// block look as if the engine side had published another frame, so that the
// viewer reads one each time it draws, as it does while a game plays. Each
// pulse publishes the dump's units again under the next frame number, in the
// other frame slot, and marks as rewritten what the engine side wrote in the
// dump's own last frame: the piece entries and projectile slots of that frame,
// and the builder list. Nothing moves (the records are the same), but the
// reader copies, decodes and uploads what it would for such a frame. Events
// and features are not repeated.
import {
  BuilderList,
  FrameSlot,
  Header,
  PieceEntry,
  PROJECTILE_RECORD_WORDS,
  ProjectileTable,
  ProjectileWord,
  UNIT_RECORD_WORDS,
} from "../reader/layout.ts";

const PIECE_ENTRY_WORDS = PieceEntry.bytes / 4;

export class FramePulse {
  /** Units whose pieces the dump's last frame wrote (re-read on every pulse). */
  readonly pieceUnits: Uint32Array;
  /** Projectile slots the dump's last frame wrote. */
  readonly projectileSlots: Uint32Array;
  private readonly u32: Uint32Array;
  private readonly i32: Int32Array;
  private readonly slots: [number, number];
  private readonly unitWords: number;
  private frame: number;

  constructor(buffer: ArrayBufferLike, blockOffset: number) {
    const header = new Uint32Array(buffer, blockOffset, 64);
    this.u32 = new Uint32Array(buffer, blockOffset, (header[Header.blockBytes / 4] as number) / 4);
    this.i32 = new Int32Array(this.u32.buffer, this.u32.byteOffset, this.u32.length);
    const first = this.word(Header.frameSlotOffset) / 4;
    const second = first + this.word(Header.frameSlotBytes) / 4;
    const latest = (this.word(Header.publishCount) - 1) % 2;
    this.slots = latest === 0 ? [first, second] : [second, first];
    this.frame = this.i32[this.slots[0] + FrameSlot.frame / 4] as number;
    this.unitWords =
      (this.u32[this.slots[0] + FrameSlot.unitCount / 4] as number) * UNIT_RECORD_WORDS;
    this.pieceUnits = this.writtenPieceEntries();
    this.projectileSlots = this.writtenProjectiles();
  }

  /** Publishes the next frame. */
  pulse(): void {
    const frame = ++this.frame;
    const [from, to] = this.slots;
    this.u32.copyWithin(to, from, from + FrameSlot.bytes / 4 + this.unitWords);
    this.i32[to + FrameSlot.frame / 4] = frame;
    this.bumpPieces(frame);
    this.bumpProjectiles(frame);
    this.bumpBuilders(frame);
    this.slots.reverse();
    Atomics.add(this.u32, Header.publishCount / 4, 1);
  }

  private bumpPieces(frame: number): void {
    const directory = this.word(Header.pieceDirectoryOffset) / 4;
    for (const id of this.pieceUnits) {
      const at = directory + id * PIECE_ENTRY_WORDS;
      this.u32[at + PieceEntry.sequence / 4] += 2;
      this.i32[at + PieceEntry.frame / 4] = frame;
    }
  }

  private bumpProjectiles(frame: number): void {
    const records = this.projectileRecords();
    for (const slot of this.projectileSlots) {
      const at = records + slot * PROJECTILE_RECORD_WORDS;
      this.u32[at + ProjectileWord.sequence] += 2;
      this.i32[at + ProjectileWord.frame] = frame;
    }
  }

  private bumpBuilders(frame: number): void {
    const list = this.word(Header.buildersOffset) / 4;
    if (list === 0) return;
    this.u32[list + BuilderList.sequence / 4] += 2;
    this.i32[list + BuilderList.frame / 4] = frame;
  }

  // The units of the frame whose piece entry is from that frame.
  private writtenPieceEntries(): Uint32Array {
    const directory = this.word(Header.pieceDirectoryOffset) / 4;
    const records = this.slots[0] + FrameSlot.bytes / 4;
    const ids: number[] = [];
    for (let w = 0; w < this.unitWords; w += UNIT_RECORD_WORDS) {
      const id = this.u32[records + w] as number;
      const at = directory + id * PIECE_ENTRY_WORDS;
      if (this.i32[at + PieceEntry.frame / 4] === this.frame && this.u32[at] !== 0) ids.push(id);
    }
    return Uint32Array.from(ids);
  }

  private writtenProjectiles(): Uint32Array {
    const table = this.word(Header.projectilesOffset) / 4;
    const records = this.projectileRecords();
    const inUse = this.u32[table + ProjectileTable.slotsInUse / 4] as number;
    const slots: number[] = [];
    for (let slot = 0; slot < inUse; slot++) {
      const at = records + slot * PROJECTILE_RECORD_WORDS;
      if (this.i32[at + ProjectileWord.frame] === this.frame) slots.push(slot);
    }
    return Uint32Array.from(slots);
  }

  private projectileRecords(): number {
    const table = this.word(Header.projectilesOffset) / 4;
    return table + (this.u32[table + ProjectileTable.recordsOffset / 4] as number) / 4;
  }

  private word(byteOffset: number): number {
    return this.u32[byteOffset / 4] as number;
  }
}
