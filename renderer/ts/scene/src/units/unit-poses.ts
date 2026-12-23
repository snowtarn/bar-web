// The units' piece poses, kept in the piece palette: on
// each new simulation frame, every drawn unit whose piece entry has a new
// sequence is read, its pieces composed into model space and written as the
// palette's current transforms, the old current ones becoming the previous
// (the shader interpolates between them like unit positions). A unit that moved
// its pieces last frame and not in this one gets previous = current. A reader
// that skipped frames catches up the same way: the sequence says what changed.
// Units whose pieces are unknown are drawn in their definition's rest pose.
// Only the units drawn as models are posed (`wanted`, from the last frame
// drawn); the others are left as they are and caught up, from what the block
// holds then, when they are drawn as a model again (catchUp): in an overview
// most units are icons, and their pieces would be read for nothing.
// Each piece's last record and its decoded transform are kept, so that only
// records that changed are decoded again.
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import { copyFew } from "../math/copy.ts";
import { PALETTE_FLOATS, type PaletteStore } from "../models/palette-store.ts";
import { composePieces, decodePiece, restPiece, TRANSFORM_FLOATS } from "../models/pieces.ts";
import { PieceCopy } from "../reader/interface-reader.ts";
import { PIECE_RECORD_WORDS } from "../reader/layout.ts";

/** What this reads of the block (InterfaceReader has it). */
export interface PieceSource {
  pieceSequence(id: number): number;
  readPieces(id: number, into: PieceCopy): boolean;
}

/** The live units (UnitMirror has them). */
export interface LiveUnits {
  readonly count: number;
  readonly ids: Uint32Array;
  readonly def: Uint16Array;
}

/** Which units to pose (UnitBatches has the units it drew as models). */
export interface WantedUnits {
  has(id: number): boolean;
}

const EVERY_UNIT: WantedUnits = { has: () => true };

interface ModelPose {
  parents: Int32Array;
  restBase: number; // the definition's rest pose in the palette
}

export interface PoseStats {
  unitsRead: number; // this frame
  piecesRead: number;
  totalUnitsRead: number;
  totalPiecesRead: number;
  mismatched: number; // entries whose definition or piece count did not match the model
  tracked: number; // units with their own range in the palette
}

const NONE = -1;

/** Where a model's rest pose is in the piece palette (what feature, ghost and projectile models need of UnitPoses). */
export interface RestPoses {
  restBaseOf(key: number): number;
}

export class UnitPoses implements Growable {
  readonly stats: PoseStats = {
    unitsRead: 0,
    piecesRead: 0,
    totalUnitsRead: 0,
    totalPiecesRead: 0,
    mismatched: 0,
    tracked: 0,
  };
  private readonly source: PieceSource;
  private readonly palette: PaletteStore;
  private readonly models: (ModelPose | undefined)[] = [];
  private base: Int32Array; // per unit id: its range in the palette, or NONE
  private baseDef: Uint16Array;
  private known: Uint32Array; // the entry sequence last applied
  private moving: Uint8Array; // its pieces changed in the last frame applied
  private seenAt: Int32Array;
  private readAt: Int32Array; // the update in which its pieces were last read
  private stale: Uint8Array; // skipped since its pose was last brought up to date
  private tracked: Uint32Array; // ids with a range, tracked[0 .. trackedCount)
  private trackedCount = 0;
  private readonly copy = new PieceCopy();
  private readonly composed = new Float32Array(1024 * TRANSFORM_FLOATS);
  // By palette piece, like the palette: the record last decoded and its transform.
  private records = new Uint32Array(0);
  private local = new Float32Array(0);
  private updates = 0;
  /** Off: every unit is drawn in its definition's rest pose (for comparisons). */
  enabled = true;

  constructor(source: PieceSource, palette: PaletteStore, slots = MIN_SLOTS) {
    this.source = source;
    this.palette = palette;
    this.base = new Int32Array(slots).fill(NONE);
    this.baseDef = new Uint16Array(slots);
    this.known = new Uint32Array(slots);
    this.moving = new Uint8Array(slots);
    this.seenAt = new Int32Array(slots).fill(-1);
    this.readAt = new Int32Array(slots).fill(-1);
    this.stale = new Uint8Array(slots);
    this.tracked = new Uint32Array(slots);
  }

  /** Makes room for unit ids below `slots`; what is tracked is kept. */
  reserve(slots: number): void {
    this.base = grown(this.base, slots, 1, NONE);
    this.baseDef = grown(this.baseDef, slots);
    this.known = grown(this.known, slots);
    this.moving = grown(this.moving, slots);
    this.seenAt = grown(this.seenAt, slots, 1, -1);
    this.readAt = grown(this.readAt, slots, 1, -1);
    this.stale = grown(this.stale, slots);
    this.tracked = grown(this.tracked, slots);
  }

  /** A definition's model is loaded: its pieces' parents and offsets (the rest
   * pose). False if it has more pieces than a unit's entry can carry. */
  addModel(def: number, parents: Int32Array, offsets: Float32Array): boolean {
    if (this.models[def]) return true;
    if (parents.length > this.copy.words.length / 4) return false;
    const restBase = this.allocate(parents.length);
    for (let i = 0; i < parents.length; i++) {
      restPiece(offsets.subarray(i * 3, i * 3 + 3), this.local, (restBase + i) * TRANSFORM_FLOATS);
    }
    this.writeComposed(restBase, parents, true);
    this.models[def] = { parents, restBase };
    return true;
  }

  /** Where unit `id`'s pieces are in the palette (its definition's rest pose if
   * its own are unknown); -1 if the definition has no model. */
  baseOf(id: number, def: number): number {
    const own = this.base[id] as number;
    if (this.enabled && own !== NONE && this.baseDef[id] === def) return own;
    return this.models[def]?.restBase ?? NONE;
  }

  /** How many pieces definition (or model key) `def`'s model has; 0 if it has none. */
  pieceCountOf(def: number): number {
    return this.models[def]?.parents.length ?? 0;
  }

  /** Where definition (or model key) `def`'s rest pose is in the palette; -1 if it has no model. */
  restBaseOf(def: number): number {
    return this.models[def]?.restBase ?? NONE;
  }

  /** After a new simulation frame was applied to `units`: poses the wanted ones. */
  update(units: LiveUnits, wanted: WantedUnits = EVERY_UNIT): void {
    const now = ++this.updates;
    this.stats.unitsRead = 0;
    this.stats.piecesRead = 0;
    for (let i = 0; i < units.count; i++) {
      const id = units.ids[i] as number;
      const def = units.def[id] as number;
      const model = this.models[def];
      if (!model || id >= this.base.length) continue;
      this.seenAt[id] = now;
      if (wanted.has(id)) this.updateUnit(id, def, model);
      else this.stale[id] = 1;
    }
    this.sweep(now);
    this.stats.tracked = this.trackedCount;
  }

  /** Time did not follow on: every unit's pose starts afresh at its next update. */
  restart(): void {
    for (let i = 0; i < this.trackedCount; i++) this.stale[this.tracked[i] as number] = 1;
  }

  /** Units just drawn as a model again (ids[0 .. count)): brought up to date now. */
  catchUp(units: LiveUnits, ids: Uint32Array, count: number): void {
    for (let i = 0; i < count; i++) {
      const id = ids[i] as number;
      if (id >= this.base.length || this.stale[id] === 0) continue;
      const def = units.def[id] as number;
      const model = this.models[def];
      if (model) this.updateUnit(id, def, model);
    }
    this.stats.tracked = this.trackedCount;
  }

  /** The index (in `units`) of the unit with the most pieces among those whose
   * pieces changed in the latest frame, or -1: one to watch moving. */
  liveliest(units: LiveUnits): number {
    let best = -1;
    let most = 0;
    for (let i = 0; i < units.count; i++) {
      const id = units.ids[i] as number;
      if (id >= this.readAt.length || this.readAt[id] !== this.updates) continue;
      const pieces = this.models[units.def[id] as number]?.parents.length ?? 0;
      if (pieces > most) [best, most] = [i, pieces];
    }
    return best;
  }

  /** A model was just added: poses its definition's units now (without
   * waiting for the next frame, which a dumped block never has). */
  adopt(units: LiveUnits, def: number): void {
    const model = this.models[def];
    if (!model) return;
    for (let i = 0; i < units.count; i++) {
      const id = units.ids[i] as number;
      if (units.def[id] !== def || id >= this.base.length) continue;
      this.seenAt[id] = this.updates;
      this.updateUnit(id, def, model);
    }
    this.stats.tracked = this.trackedCount;
  }

  private updateUnit(id: number, def: number, model: ModelPose): void {
    // A unit skipped meanwhile starts from its pose now, not from a stale one.
    const fresh = this.ensureRange(id, def, model) || this.stale[id] === 1;
    this.stale[id] = 0;
    const sequence = this.source.pieceSequence(id);
    const changed = sequence !== 0 && (sequence & 1) === 0 && sequence !== this.known[id];
    if (changed && this.read(id, def, model, fresh)) return;
    if (this.moving[id] === 1) {
      this.settle(id, model.parents.length);
      this.moving[id] = 0;
    }
  }

  // Gives the unit its own range (in the rest pose) if it has none; true if new.
  private ensureRange(id: number, def: number, model: ModelPose): boolean {
    if (this.base[id] !== NONE && this.baseDef[id] === def) return false;
    if (this.base[id] !== NONE) this.release(id);
    const count = model.parents.length;
    const base = this.allocate(count);
    const data = this.palette.data;
    data.copyWithin(
      base * PALETTE_FLOATS,
      model.restBase * PALETTE_FLOATS,
      (model.restBase + count) * PALETTE_FLOATS,
    );
    this.local.copyWithin(
      base * TRANSFORM_FLOATS,
      model.restBase * TRANSFORM_FLOATS,
      (model.restBase + count) * TRANSFORM_FLOATS,
    );
    // No record has these flags: every piece is decoded at the first read.
    this.records.fill(0xffffffff, base * PIECE_RECORD_WORDS, (base + count) * PIECE_RECORD_WORDS);
    this.palette.touch(base, count);
    this.base[id] = base;
    this.baseDef[id] = def;
    this.known[id] = 0;
    this.moving[id] = 0;
    this.tracked[this.trackedCount++] = id;
    return true;
  }

  // Reads the unit's pieces and makes them its current pose; false if it could not.
  private read(id: number, def: number, model: ModelPose, fresh: boolean): boolean {
    const { copy } = this;
    const count = model.parents.length;
    if (!this.source.readPieces(id, copy)) return false;
    if (copy.unitDefId !== def || copy.count !== count) {
      this.known[id] = copy.sequence; // not for this model: stay in the rest pose
      this.stats.mismatched++;
      return false;
    }
    const base = this.base[id] as number;
    for (let p = 0; p < count; p++) this.decodeIfChanged(base + p, p);
    this.writeComposed(base, model.parents, fresh);
    this.known[id] = copy.sequence;
    this.moving[id] = 1;
    this.readAt[id] = this.updates;
    this.stats.unitsRead++;
    this.stats.piecesRead += count;
    this.stats.totalUnitsRead++;
    this.stats.totalPiecesRead += count;
    return true;
  }

  // Decodes record p of the copy into palette piece `at`, unless it is the record there.
  private decodeIfChanged(at: number, p: number): void {
    const words = this.copy.words;
    const kept = this.records;
    const w = at * PIECE_RECORD_WORDS;
    const r = p * PIECE_RECORD_WORDS;
    if (
      kept[w] === words[r] &&
      kept[w + 1] === words[r + 1] &&
      kept[w + 2] === words[r + 2] &&
      kept[w + 3] === words[r + 3]
    )
      return;
    copyFew(words, r, kept, w, PIECE_RECORD_WORDS);
    decodePiece(words, p, this.local, at * TRANSFORM_FLOATS);
  }

  // A range of the palette, with room for its records and transforms here too.
  private allocate(count: number): number {
    const base = this.palette.allocate(count);
    const capacity = this.palette.capacity;
    if (this.local.length < capacity * TRANSFORM_FLOATS) {
      const local = new Float32Array(capacity * TRANSFORM_FLOATS);
      local.set(this.local);
      this.local = local;
      const records = new Uint32Array(capacity * PIECE_RECORD_WORDS);
      records.set(this.records);
      this.records = records;
    }
    return base;
  }

  // Composes the local transforms at `base` into model space and writes them as
  // the current pose there; the old current pose becomes the previous (or the
  // new one, if `both`).
  private writeComposed(base: number, parents: Int32Array, both: boolean): void {
    composePieces(this.local, base * TRANSFORM_FLOATS, parents, this.composed, 0);
    const data = this.palette.data;
    for (let p = 0; p < parents.length; p++) {
      const at = (base + p) * PALETTE_FLOATS;
      const from = p * TRANSFORM_FLOATS;
      const current = at + TRANSFORM_FLOATS;
      if (both) copyFew(this.composed, from, data, at, TRANSFORM_FLOATS);
      else copyFew(data, current, data, at, TRANSFORM_FLOATS);
      copyFew(this.composed, from, data, current, TRANSFORM_FLOATS);
    }
    this.palette.touch(base, parents.length);
  }

  // No change this frame: the previous pose catches up with the current one.
  private settle(id: number, count: number): void {
    const base = this.base[id] as number;
    const data = this.palette.data;
    for (let p = 0; p < count; p++) {
      const at = (base + p) * PALETTE_FLOATS;
      data.copyWithin(at, at + TRANSFORM_FLOATS, at + PALETTE_FLOATS);
    }
    this.palette.touch(base, count);
  }

  // Frees the ranges of units not in this frame.
  private sweep(now: number): void {
    for (let i = 0; i < this.trackedCount; ) {
      const id = this.tracked[i] as number;
      if (this.seenAt[id] === now) {
        i++;
        continue;
      }
      this.release(id);
    }
  }

  private release(id: number): void {
    const model = this.models[this.baseDef[id] as number];
    if (model) this.palette.free(this.base[id] as number, model.parents.length);
    this.base[id] = NONE;
    const at = this.tracked.indexOf(id);
    if (at >= 0 && at < this.trackedCount) {
      this.tracked[at] = this.tracked[--this.trackedCount] as number;
    }
  }
}
