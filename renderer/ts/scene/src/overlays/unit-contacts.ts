// Where units and buildings meet the ground (a look being tried out, Quality.look): the ground
// close around a model's foot is in its shade, and around a building it is trodden and dirty. A
// blob of the size of the model's box, drawn by webgpu's ground-contact.wgsl.
import type { UnitDefInfo } from "../reader/records.ts";
import { BOX_FLOATS, type DefShapes } from "../units/unit-batches.ts";
import { type Plate, PlateInstances } from "./ground-plates.ts";

/** How far the dirt reaches beyond a building's footprint, as a share of its shorter half side, its least and most (elmos). */
const DIRT = { share: 0.7, least: 14, most: 44 } as const;
/** How far the shade of a unit that moves reaches beyond its box. */
const SHADE = 7;
/** A moving unit's feet or tracks take so much of its box. */
const FOOT = 0.72;

export class UnitContacts extends PlateInstances {
  private defs: readonly (UnitDefInfo | undefined)[] = [];
  private readonly shapes: DefShapes;

  constructor(shapes: DefShapes) {
    super();
    this.shapes = shapes;
  }

  setDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.defs = defs;
    this.plates = defs.map((_, id) => this.contactOf(id));
  }

  /** Definition `id`'s model is in, and with it its box. */
  modelLoaded(id: number): void {
    if (id < this.defs.length) this.plates[id] = this.contactOf(id);
  }

  private contactOf(id: number): Plate | null {
    const def = this.defs[id];
    return def ? contactOf(def, id, this.shapes) : null;
  }
}

/** Its rect: the blob's half sizes x and z, how far it reaches beyond them, 1 for a building. */
function contactOf(def: UnitDefInfo, id: number, shapes: DefShapes): Plate | null {
  if (def.canFly || shapes.hasBox[id] !== 1) return null;
  if (def.building) return trodden(def);
  const at = id * BOX_FLOATS;
  const [x = 0, , z = 0, boxX = 0, , boxZ = 0] = shapes.box.subarray(at, at + BOX_FLOATS);
  return blob(boxX * FOOT, boxZ * FOOT, SHADE, 0, [x, z]);
}

// By a building's footprint: its model's box holds blades and barrels too.
function trodden({ footprintX, footprintZ }: UnitDefInfo): Plate {
  const halfX = footprintX / 2;
  const halfZ = footprintZ / 2;
  const reach = Math.min(Math.max(Math.min(halfX, halfZ) * DIRT.share, DIRT.least), DIRT.most);
  return blob(halfX, halfZ, reach, 1);
}

function blob(x: number, z: number, soft: number, kind: number, middle?: [number, number]): Plate {
  return { halfX: x + soft, halfZ: z + soft, alpha: 1, middle, rect: [x, z, soft, kind] };
}
