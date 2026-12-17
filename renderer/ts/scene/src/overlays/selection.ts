// The selected units, as the page set them, and their rings: one under
// each selected unit that is alive and drawn as seen, written each frame
// where the unit is drawn. When time did not follow on (a seek),
// only the units that are still there, as the same definition, stay selected.

import { type Growable, grown, limitOf, MIN_SLOTS } from "../frame/growth.ts";
import type { DefShapes } from "../units/unit-batches.ts";
import type { UnitMirror } from "../units/unit-mirror.ts";
import { Seen, type Visibility } from "../units/unit-visibility.ts";
import { type Discs, RING_FLOATS } from "./discs.ts";

const RING_SCALE = 0.8; // a ring's radius, in the model's bounding radius
const RING_MIN = 10; // elmos

export class Selection implements Growable {
  private ids: Uint32Array; // ids[0 .. count)
  private marks: Uint8Array; // 1 for a selected id
  private defs: Uint16Array; // each selected unit's definition before a restart
  private count = 0;
  private pruning = false; // a restart happened: prune at the next use
  private readonly place = new Float32Array(8);

  constructor(slots = MIN_SLOTS) {
    this.ids = new Uint32Array(slots);
    this.marks = new Uint8Array(slots);
    this.defs = new Uint16Array(slots);
  }

  /** Makes room for unit ids below `slots`; the selection is kept. */
  reserve(slots: number): void {
    this.ids = grown(this.ids, slots);
    this.marks = grown(this.marks, slots);
    this.defs = grown(this.defs, slots);
  }

  /**
   * Time did not follow on: called before the next frame is applied
   * to `mirror`. Once it is, units not in it, or of another definition (an id
   * used again), are dropped.
   */
  restart(mirror: UnitMirror): void {
    for (let i = 0; i < this.count; i++) {
      const id = this.ids[i] as number;
      this.defs[i] = mirror.def[id] as number;
    }
    this.pruning = true;
  }

  private prune(mirror: UnitMirror): void {
    this.pruning = false;
    let kept = 0;
    for (let i = 0; i < this.count; i++) {
      const id = this.ids[i] as number;
      if (mirror.alive(id) && mirror.def[id] === this.defs[i]) this.ids[kept++] = id;
      else this.marks[id] = 0;
    }
    this.count = kept;
  }

  /** Selects these units. */
  set(ids: readonly number[]): void {
    this.reserve(Math.max(limitOf(ids, ids.length), ids.length));
    for (let i = 0; i < this.count; i++) this.marks[this.ids[i] as number] = 0;
    this.count = 0;
    for (const id of ids) {
      this.ids[this.count++] = id;
      this.marks[id] = 1;
    }
  }

  /** How many units are selected (alive or not), and the i-th. */
  get size(): number {
    return this.count;
  }

  idAt(i: number): number {
    return this.ids[i] as number;
  }

  /** Whether unit `id` is selected. */
  has(id: number): boolean {
    return this.marks[id] === 1;
  }

  /** The selected units that are alive. */
  live(mirror: UnitMirror): number[] {
    if (this.pruning) this.prune(mirror);
    const live: number[] = [];
    for (let i = 0; i < this.count; i++) {
      const id = this.ids[i] as number;
      if (mirror.alive(id)) live.push(id);
    }
    return live;
  }

  /** A ring under each selected unit that is alive and seen, at `alpha` between frames. */
  writeRings(
    rings: Discs,
    mirror: UnitMirror,
    visibility: Visibility,
    shapes: DefShapes,
    alpha: number,
  ): void {
    if (this.pruning) this.prune(mirror);
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      const id = this.ids[i] as number;
      if (!mirror.alive(id)) continue;
      const team = mirror.team[id] as number;
      if (visibility.modeOf(id, team) !== Seen.Visible) continue;
      mirror.interpolate(id, alpha, this.place, 0);
      const def = mirror.def[id] as number;
      const at = n++ * RING_FLOATS;
      rings.data[at] = this.place[0] as number;
      rings.data[at + 1] = this.place[2] as number;
      rings.data[at + 2] = Math.max(RING_MIN, (shapes.radius[def] ?? 0) * RING_SCALE);
      rings.data[at + 3] = team;
    }
    rings.count = n;
  }
}
