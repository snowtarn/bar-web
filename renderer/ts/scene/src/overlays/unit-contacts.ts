// Where buildings meet the ground (Quality.look's `contact`): the soil at their walls is dirty, narrow
// and ragged. By the footprint, as a model's box holds its blades and barrels too. The shade where units
// and buildings stand is not here: Quality.look's `shadows` has it (shadow-shapes.ts). Each contact names
// the others its soil may meet, so that the shader (webgpu's ground-contact.wgsl) draws only the dirtier.
import type { UnitDefInfo } from "../reader/records.ts";
import { Discs } from "./discs.ts";
import { PLATE_FLOATS, type Plate, PlateInstances } from "./ground-plates.ts";
import type { ModelInstances } from "./shadow-shapes.ts";

/** How far the dirt reaches beyond a wall, as a share of the shorter half side, its least and most (elmos). */
const DIRT = { share: 0.35, least: 9, most: 20 } as const;

/** Others named per contact; the soil of more than these adds up. */
const NEIGHBOURS = 8;
const NONE = -1;

/** Floats per contact: a plate's (its rect: the footprint's half sizes, how far the dirt reaches), its neighbours. */
export const CONTACT_FLOATS = PLATE_FLOATS + NEIGHBOURS;

class DirtPlates extends PlateInstances {
  setDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.plates = defs.map((def) => (def?.building ? dirtAround(def) : null));
  }
}

function dirtAround({ footprintX, footprintZ }: UnitDefInfo): Plate {
  const x = footprintX / 2;
  const z = footprintZ / 2;
  const reach = Math.min(Math.max(Math.min(x, z) * DIRT.share, DIRT.least), DIRT.most);
  return { halfX: x + reach, halfZ: z + reach, alpha: 1, rect: [x, z, reach, 0] };
}

export class UnitContacts extends Discs {
  private readonly plates = new DirtPlates();

  constructor() {
    super(CONTACT_FLOATS);
  }

  override reserve(slots: number): void {
    super.reserve(slots);
    this.plates.reserve(slots);
  }

  setDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.plates.setDefs(defs);
  }

  /** Lays soil around each building among the instances. */
  write(batches: ModelInstances): void {
    const { plates, data } = this;
    plates.write(batches);
    this.count = plates.count;
    for (let i = 0; i < this.count; i++) {
      const plate = plates.data.subarray(i * PLATE_FLOATS, (i + 1) * PLATE_FLOATS);
      data.set(plate, i * CONTACT_FLOATS);
      data.fill(NONE, i * CONTACT_FLOATS + PLATE_FLOATS, (i + 1) * CONTACT_FLOATS);
    }
    this.nameNeighbours();
  }

  // From west to east, each with those that begin before it ends.
  private nameNeighbours(): void {
    const order = Uint32Array.from({ length: this.count }, (_, i) => i);
    order.sort((a, b) => this.west(a) - this.west(b));
    for (let k = 0; k < order.length; k++) {
      const a = order[k] as number;
      const east = this.at(a, 0) + this.reachOf(a);
      for (let next = k + 1; next < order.length; next++) {
        const b = order[next] as number;
        if (this.west(b) > east) break;
        if (this.meet(a, b)) this.name(a, b);
      }
    }
  }

  private at(i: number, float: number): number {
    return this.data[i * CONTACT_FLOATS + float] as number;
  }

  private reachOf(i: number): number {
    return Math.hypot(this.at(i, 6), this.at(i, 7));
  }

  private west(i: number): number {
    return this.at(i, 0) - this.reachOf(i);
  }

  private meet(a: number, b: number): boolean {
    const apart = Math.hypot(this.at(a, 0) - this.at(b, 0), this.at(a, 2) - this.at(b, 2));
    return apart < this.reachOf(a) + this.reachOf(b);
  }

  // Each to the other, or neither: with one alone, the other's soil would come on top.
  private name(a: number, b: number): void {
    const [atA, atB] = [this.free(a), this.free(b)];
    if (atA < 0 || atB < 0) return;
    this.data[atA] = b;
    this.data[atB] = a;
  }

  private free(i: number): number {
    const from = i * CONTACT_FLOATS + PLATE_FLOATS;
    const slot = this.data.subarray(from, from + NEIGHBOURS).indexOf(NONE);
    return slot < 0 ? NONE : from + slot;
  }
}
