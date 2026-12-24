// Where buildings meet the ground (a look being tried out, Quality.look): the soil at their walls is
// dirty, narrow and ragged. By the footprint, as a model's box holds its blades and barrels too. The
// shade where units and buildings stand is not here: Quality.look's shadows have it (shadow-shapes.ts).
// Drawn by webgpu's ground-contact.wgsl.
import type { UnitDefInfo } from "../reader/records.ts";
import { type Plate, PlateInstances } from "./ground-plates.ts";

/** How far the dirt reaches beyond a wall, as a share of the shorter half side, its least and most (elmos). */
const DIRT = { share: 0.35, least: 9, most: 20 } as const;

export class UnitContacts extends PlateInstances {
  setDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.plates = defs.map((def) => (def?.building ? dirtAround(def) : null));
  }
}

/** Its rect: the footprint's half sizes x and z, how far the dirt reaches beyond them. */
function dirtAround({ footprintX, footprintZ }: UnitDefInfo): Plate {
  const x = footprintX / 2;
  const z = footprintZ / 2;
  const reach = Math.min(Math.max(Math.min(x, z) * DIRT.share, DIRT.least), DIRT.most);
  return { halfX: x + reach, halfZ: z + reach, alpha: 1, rect: [x, z, reach, 0] };
}
