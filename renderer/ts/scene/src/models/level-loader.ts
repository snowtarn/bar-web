// Loads the levels of detail of unit models as they are needed: a level is fetched once a unit
// (or its shadow) is large enough on screen to need it, the nearest unit's model first and of one
// model the coarser level first, one file at a time. Until it is here something else stands in for
// it (level-choice.ts). What nothing has needed for a while is dropped again. A model's levels
// have textures of their own, so none is fetched before those can be drawn: first their previews,
// then a middle step once a unit is so near that it shows, and the whole files once that shows too.
// What could not be read for now (unread.ts) is asked for again, if still needed, after retryLost().

import { type LevelChoice, levelBit } from "../units/level-choice.ts";
import type { LevelEntry, LevelIndex, LevelledModel } from "./level-index.ts";
import type { LevelMesh } from "./model-mesh.ts";
import { orUnread, Unread } from "./unread.ts";

export interface LevelAssets {
  index: LevelIndex;
  /** The bytes of a level's file. */
  fetch(entry: LevelEntry): Promise<Uint8Array>;
  /** Throws on a file it cannot read. */
  parse(bytes: Uint8Array): LevelMesh;
}

/** The GPU side of levels: a backend without it draws every model as its own file. */
export interface LevelSink {
  setLevel(def: number, level: number, mesh: LevelMesh, material: number): void;
  dropLevel(def: number, level: number): void;
}

/** A model's textures on the GPU. */
export interface Dressed {
  material: number;
  /** Loads more of those of which there is only a preview: their middle step, or the whole files. */
  sharpen(whole: boolean): void;
}

/** A model's textures once they can be drawn; null when one cannot be read. */
export type Dress = (def: number, textures: LevelledModel["textures"]) => Promise<Dressed | null>;

export interface LevelStats {
  loaded: number; // on the GPU now
  bytes: number; // downloaded
  dropped: number;
  failed: string[];
}

/** The middle step is this many times as sharp as the preview (512 and 1024 texels a side). */
const HALF_SHARPER = 2;

/** A level nothing has needed for this long is dropped (milliseconds). */
export const KEEP_MS = 60_000;

interface Known {
  def: number;
  model: LevelledModel;
  dressed: Dressed | null; // null: its textures are not asked for or not here yet
  loaded: number; // levels, as bits
  failed: number;
  lost: number; // could not be read for now
  neededAt: number[]; // by level: when something last needed it
}

export class LevelLoader {
  readonly stats: LevelStats = { loaded: 0, bytes: 0, dropped: 0, failed: [] };
  private readonly assets: LevelAssets;
  private readonly sink: LevelSink;
  private readonly choice: LevelChoice;
  private readonly dress: Dress;
  private readonly known: Known[] = [];
  private busy = 0;
  private waiting: (() => void)[] = [];

  constructor(assets: LevelAssets, sink: LevelSink, choice: LevelChoice, dress: Dress) {
    this.assets = assets;
    this.sink = sink;
    this.choice = choice;
    this.dress = dress;
  }

  /** Definition `def`, whose own model at `path` is drawn, may have levels from now on. */
  add(def: number, path: string): void {
    const model = this.assets.index.models[path.toLowerCase()];
    if (!model) return;
    const errors = model.levels.map(({ error }) => error);
    this.choice.set(def, errors);
    this.known.push({
      def,
      model,
      dressed: null,
      loaded: 0,
      failed: 0,
      lost: 0,
      neededAt: model.levels.map(() => 0),
    });
  }

  /** After a frame, at time `now` (ms): fetches what it lacked, drops what is needed no more. */
  frameDrawn(now: number): void {
    for (const known of this.known) {
      this.keep(known, now);
      this.sharpenIfNear(known);
    }
    if (this.busy > 0) return;
    const next = this.nearestLacking();
    if (next) void this.advance(next);
    else for (const resolve of this.waiting.splice(0)) resolve();
  }

  /** Levels and textures that could not be read are asked for again, once a frame needs them. */
  retryLost(): void {
    for (const known of this.known) known.lost = 0;
  }

  /** Resolves after the first frame that lacks no level. */
  settled(): Promise<void> {
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private keep(known: Known, now: number): void {
    const wanted = this.choice.wanted[known.def] as number;
    for (let level = 1; level <= known.neededAt.length; level++) {
      if (wanted & levelBit(level)) known.neededAt[level - 1] = now;
      else if (known.loaded & levelBit(level)) this.dropIfOld(known, level, now);
    }
  }

  private sharpenIfNear({ def, model, dressed }: Known): void {
    const nearness = this.choice.nearness[def] as number;
    if (nearness > model.previewUntil)
      dressed?.sharpen(nearness > model.previewUntil * HALF_SHARPER);
  }

  private dropIfOld(known: Known, level: number, now: number): void {
    if (now - (known.neededAt[level - 1] as number) < KEEP_MS) return;
    this.choice.setLoaded(known.def, level, false);
    this.sink.dropLevel(known.def, level);
    known.loaded &= ~levelBit(level);
    this.stats.loaded--;
    this.stats.dropped++;
  }

  private lacking({ def, loaded, failed, lost }: Known): number {
    return (this.choice.wanted[def] as number) & ~(loaded | failed | lost);
  }

  private nearestLacking(): Known | null {
    let nearest: Known | null = null;
    for (const known of this.known)
      if (this.lacking(known) !== 0 && (!nearest || this.nearer(known, nearest))) nearest = known;
    return nearest;
  }

  private nearer(a: Known, b: Known): boolean {
    const { nearness } = this.choice;
    return (nearness[a.def] as number) > (nearness[b.def] as number);
  }

  // One step for a model that lacks a level: its textures, then the coarsest one it lacks.
  private async advance(known: Known): Promise<void> {
    this.busy++;
    if (known.dressed === null) await this.dressUp(known);
    else await this.load(known, coarsestOf(this.lacking(known)), known.dressed.material);
    this.busy--;
  }

  private async dressUp(known: Known): Promise<void> {
    known.dressed = await this.dress(known.def, known.model.textures);
    if (known.dressed !== null) return;
    known.lost = -1; // all of its levels: it stays its own model
    for (const texture of known.model.textures) this.tell(texture);
  }

  private async load(known: Known, level: number, material: number): Promise<void> {
    const entry = known.model.levels[level - 1] as LevelEntry;
    try {
      const mesh = this.assets.parse(await orUnread(() => this.assets.fetch(entry)));
      this.sink.setLevel(known.def, level, mesh, material);
      this.choice.setLoaded(known.def, level, true);
      known.loaded |= levelBit(level);
      this.stats.loaded++;
      this.stats.bytes += entry.bytes;
    } catch (error) {
      if (error instanceof Unread) known.lost |= levelBit(level);
      else known.failed |= levelBit(level);
      this.tell(`${entry.file}: ${error}`);
    }
  }

  private tell(failure: string): void {
    if (!this.stats.failed.includes(failure)) this.stats.failed.push(failure);
  }
}

const coarsestOf = (levels: number) => 31 - Math.clz32(levels);
