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
    data.fill(NONE, 0, this.count * CONTACT_FLOATS);
    for (let i = 0; i < this.count; i++)
      for (let k = 0; k < PLATE_FLOATS; k++)
        data[i * CONTACT_FLOATS + k] = plates.data[i * PLATE_FLOATS + k] as number;
    this.nameNeighbours();
  }

  // From west to east, each with those that begin before it ends.
  private nameNeighbours(): void {
    const { data, count } = this;
    const reach = new Float64Array(count);
    const west = new Float64Array(count);
    for (let i = 0, at = 0; i < count; i++, at += CONTACT_FLOATS) {
      reach[i] = Math.hypot(data[at + 6] as number, data[at + 7] as number);
      west[i] = (data[at] as number) - (reach[i] as number);
    }
    const order = Array.from(west.keys()).sort((a, b) => (west[a] as number) - (west[b] as number));
    for (const [k, a] of order.entries()) {
      const east = (west[a] as number) + 2 * (reach[a] as number);
      for (let next = k + 1; next < count; next++) {
        const b = order[next] as number;
        if ((west[b] as number) > east) break;
        if (this.apart(a, b) < (reach[a] as number) + (reach[b] as number)) this.name(a, b);
      }
    }
  }

  private apart(a: number, b: number): number {
    const { data } = this;
    const [atA, atB] = [a * CONTACT_FLOATS, b * CONTACT_FLOATS];
    const x = (data[atA] as number) - (data[atB] as number);
    const z = (data[atA + 2] as number) - (data[atB + 2] as number);
    return Math.sqrt(x * x + z * z);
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
    for (let at = from; at < from + NEIGHBOURS; at++) if (this.data[at] === NONE) return at;
    return NONE;
  }
}
