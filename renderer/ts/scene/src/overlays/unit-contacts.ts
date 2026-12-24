// Where units and buildings meet the ground (a look being tried out, Quality.look): the ground
// close around a model's foot is in its shade, and around a building it is trodden and dirty. A
// blob of the size of the model's box, drawn by webgpu's ground-contact.wgsl.
import type { UnitDefInfo } from "../reader/records.ts";
import { BOX_FLOATS, type DefShapes } from "../units/unit-batches.ts";
import { type Plate, PlateInstances } from "./ground-plates.ts";

/** How far the dirt reaches beyond a building's box, as a share of its shorter half side, and at most (elmos). */
const DIRT = { share: 0.8, most: 40 } as const;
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
  const at = id * BOX_FLOATS;
  const [x = 0, , z = 0, boxX = 0, , boxZ = 0] = shapes.box.subarray(at, at + BOX_FLOATS);
  const share = def.building ? 1 : FOOT;
  const halfX = boxX * share;
  const halfZ = boxZ * share;
  const soft = def.building ? Math.min(Math.min(halfX, halfZ) * DIRT.share, DIRT.most) : SHADE;
  const rect = [halfX, halfZ, soft, def.building ? 1 : 0];
  return { halfX: halfX + soft, halfZ: halfZ + soft, alpha: 1, middle: [x, z], rect };
}
