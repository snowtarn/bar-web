// The units of a chunk, collected frame by frame: each unit's life in it with its record in every
// frame, and what its script made of its pieces.
import { Flags, UnitRecord } from "../../../../../renderer/ts/scene/dist/interface.js";
import type { GameFrame, UnitPieces } from "../replay.ts";

const WORDS = UnitRecord.bytes / 4;
const DEF_WORD = UnitRecord.unitDefId / 4;

/** A unit's pieces from a frame of its life on. */
export interface Pose {
  t: number; // of the life
  records: Uint32Array;
}

export class Life {
  readonly id: number;
  readonly type: number;
  readonly from: number; // its first frame in the chunk
  readonly poses: Pose[] = [];
  frames = 0;
  private words = new Uint32Array(8 * WORDS);

  constructor(id: number, type: number, from: number) {
    this.id = id;
    this.type = type;
    this.from = from;
  }

  add(units: Uint32Array, at: number): void {
    if (this.frames * WORDS === this.words.length) this.grow();
    this.words.set(units.subarray(at, at + WORDS), this.frames++ * WORDS);
  }

  private grow(): void {
    const grown = new Uint32Array(this.words.length * 2);
    grown.set(this.words);
    this.words = grown;
  }

  /** Its records, one a frame. */
  get records(): Uint32Array {
    return this.words.subarray(0, this.frames * WORDS);
  }

  /** Whether its last record is the unit's last. */
  get dies(): boolean {
    const packed = this.words[(this.frames - 1) * WORDS + DEF_WORD] as number;
    return ((packed >>> 24) & Flags.Destroyed) !== 0;
  }

  get pieces(): number {
    return (this.poses[0]?.records.length ?? 0) / 4;
  }
}

/** Keeps every unit's last pieces over the chunks: they are written only when they change. */
export class LivesCollector {
  private readonly posed = new Map<number, Uint32Array>(); // by unit id
  private lives: Life[] = [];
  private living = new Map<number, Life>();
  private t = 0;

  add(f: GameFrame): void {
    for (const p of f.pieces) this.posed.set(p.id, p.records);
    const now = new Map<number, Life>();
    for (let r = 0; r < f.unitCount; r++) {
      const at = r * WORDS;
      const id = f.units[at] as number;
      const life =
        this.living.get(id) ?? this.begin(id, (f.units[at + DEF_WORD] as number) & 0xffff);
      life.add(f.units, at);
      now.set(id, life);
    }
    for (const p of f.pieces) this.pose(now.get(p.id), p);
    for (const [id, life] of now) if (life.dies) now.delete(id); // its id can be used again
    this.living = now;
    this.t++;
  }

  private begin(id: number, type: number): Life {
    const life = new Life(id, type, this.t);
    const records = this.posed.get(id);
    if (records) life.poses.push({ t: 0, records });
    this.lives.push(life);
    return life;
  }

  private pose(life: Life | undefined, p: UnitPieces): void {
    if (!life) return;
    const t = this.t - life.from;
    if (p.records.length === 0 && t > 0) return; // it dies in this frame (a reader knows)
    if (t === 0) life.poses.length = 0;
    if (life.pieces !== p.records.length / 4 && t > 0)
      throw new Error(`unit ${p.id} has another number of pieces in frame ${t} of its life`);
    life.poses.push({ t, records: p.records });
  }

  /** The chunk's lives in the order of their rows: alike units together. */
  finish(): Life[] {
    const lives = this.lives.sort(
      (a, b) => a.type - b.type || a.pieces - b.pieces || a.id - b.id || a.from - b.from,
    );
    this.lives = [];
    this.living = new Map();
    this.t = 0;
    return lives;
  }
}
