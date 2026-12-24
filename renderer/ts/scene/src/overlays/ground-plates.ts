// Ground plates: the soft dark ground around a building's foot, a texture laid on the ground under
// it, as BAR's Ground AO Plates GL4 widget draws them (gui_ground_ao_plates_gl4.lua). The textures
// are in one atlas of the game's; which building has which, and how large, the page says (a
// table from BAR's unit files). The shaders are ground-plate.wgsl, ground-plate.vert and .frag.
import type { UnitDefInfo } from "../reader/records.ts";
import { INSTANCE_FLOATS } from "../units/unit-batches.ts";
import { Discs } from "./discs.ts";
import type { ModelInstances } from "./shadow-shapes.ts";

/**
 * Floats per plate: the building's x, y, z, how opaque it is; the direction its x axis has on
 * the ground (x, z), its half sizes x and z; the texture's rectangle (u0, u1, v0, v1), or a
 * wreck's shape (wreck-plates.ts).
 */
export const PLATE_FLOATS = 12;

/** A plate is drawn as this many cells a side, which follow the ground. */
export const PLATE_CELLS = 4;
/** A building's plate has more: it bends with the slopes around the level ground (levelled-ground.ts). */
export const BUILDING_PLATE_CELLS = 12;

/** The atlas and its table, in the game. */
export const PLATE_ATLAS = "unittextures/decals/unitaoplates_atlas.dds";
export const PLATE_ATLAS_TABLE = "unittextures/decals/unitaoplates_atlas.lua";

/** By unit name: the plate's texture (its name in the atlas), its sizes x and z in elmos, how opaque (1). */
export type PlateTable = Readonly<Record<string, readonly [string, number, number, number?]>>;

type Rect = readonly number[]; // u0, u1, v0, v1

const CENTRED = [0, 0] as const;

export interface Plate {
  halfX: number;
  halfZ: number;
  alpha: number;
  /** Where its middle is, seen from the model's origin along the model's x and z axes; (0, 0) if left out. */
  middle?: readonly [number, number];
  /** Its texture's rectangle, or a blob's shape (wreck-plates.ts). */
  rect: Rect;
}

/** The rectangles of the atlas's table (a Lua file) by the texture's name, without folder and `_aoplane`. */
export function plateRects(table: string): Map<string, Rect> {
  const entry = /\["[^"]*\/([\w.]+)_aoplane\.\w+"\]\s*=\s*\{([^}]*)\}/g;
  return new Map(
    [...table.matchAll(entry)].map(([, name, list]) => [
      (name as string).toLowerCase(),
      (list as string).split(",").slice(0, 4).map(Number),
    ]),
  );
}

// The scavengers' buildings are the players' under another name.
const nameOf = (def: UnitDefInfo) => def.name.toLowerCase().replace(/_scav$/, "");

// How much of a model its fade shows: a fade above 1 is what its other level leaves (level-blends.ts).
const shownOf = (fade: number) => (fade > 1 ? 2 - fade : fade);

/** Plates under the model instances whose definition has one. */
export class PlateInstances extends Discs {
  /** By definition. */
  protected plates: (Plate | null)[] = [];

  constructor() {
    super(PLATE_FLOATS);
  }

  /** Lays a plate under each of the instances that has one; their definitions' keys start at `keyBase`. */
  write(batches: ModelInstances, keyBase = 0): void {
    this.count = 0;
    for (let r = 0; r < batches.rangeCount; r++) {
      const plate = this.plates[(batches.ranges[r * 3] as number) - keyBase];
      if (!plate) continue;
      const first = batches.ranges[r * 3 + 1] as number;
      const count = batches.ranges[r * 3 + 2] as number;
      for (let k = first; k < first + count; k++)
        this.put(batches.models, k * INSTANCE_FLOATS, plate);
    }
  }

  // The plate of the instance at `at`, turned about the vertical as the building is, and
  // fading with its model where that gives way to an icon.
  private put(models: Float32Array, at: number, plate: Plate): void {
    const { data } = this;
    const o = this.count * PLATE_FLOATS;
    if (o + PLATE_FLOATS > data.length) return;
    this.count++;
    const qx = models[at + 4] as number;
    const qy = models[at + 5] as number;
    const qz = models[at + 6] as number;
    const qw = models[at + 7] as number;
    const x = 1 - 2 * (qy * qy + qz * qz);
    const z = 2 * (qx * qz - qw * qy);
    const length = Math.sqrt(x * x + z * z) || 1;
    const middle = plate.middle ?? CENTRED;
    const mx = middle[0];
    const mz = middle[1];
    data[o] = (models[at] as number) + (x * mx - z * mz) / length;
    data[o + 1] = models[at + 1] as number;
    data[o + 2] = (models[at + 2] as number) + (z * mx + x * mz) / length;
    data[o + 3] = plate.alpha * shownOf(models[at + 8] as number);
    data[o + 4] = x / length;
    data[o + 5] = z / length;
    data[o + 6] = plate.halfX;
    data[o + 7] = plate.halfZ;
    for (let i = 0; i < 4; i++) data[o + 8 + i] = plate.rect[i] as number;
  }
}

export class GroundPlates extends PlateInstances {
  private defs: readonly (UnitDefInfo | undefined)[] = [];
  private table: PlateTable = {};
  private rects: ReadonlyMap<string, Rect> = new Map();

  setDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.defs = defs;
    this.match();
  }

  /** The buildings' plates and the atlas's rectangles; none is drawn before. */
  setPlates(table: PlateTable, rects: ReadonlyMap<string, Rect>): void {
    this.table = table;
    this.rects = rects;
    this.match();
  }

  private match(): void {
    this.plates = this.defs.map((def) => (def ? this.plateOf(nameOf(def)) : null));
  }

  private plateOf(name: string): Plate | null {
    const entry = Object.hasOwn(this.table, name) ? this.table[name] : undefined;
    const rect = entry && this.rects.get(entry[0]);
    if (!entry || !rect) return null;
    return { halfX: entry[1] / 2, halfZ: entry[2] / 2, alpha: entry[3] ?? 1, rect };
  }
}
