// The jet flames of aircraft, as BAR's Airjets GL4 widget draws them (luaui/Widgets/
// gfx_airjets_gl4.lua): at each of a unit's engines a flame along the piece's back (-z), longer
// while the unit rises and shorter while it sinks. As in BAR they burn on the ground and while
// the unit is stunned, and not when it is cloaked or crashing. Which unit has which flames the page
// says (a table made from BAR's). The shaders are jet.wgsl, jet.vert and jet.frag.
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import { clamp } from "../math/clamp.ts";
import { rotate } from "../math/rotate.ts";
import { PALETTE_FLOATS, type PaletteStore } from "../models/palette-store.ts";
import { TRANSFORM_FLOATS } from "../models/pieces.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import type { PoseSource } from "../units/unit-batches.ts";
import type { UnitMirror } from "../units/unit-mirror.ts";

/** Floats per flame: where it starts (x, y, z), half its width; its direction, its length; its colour (3), 0. */
export const JET_FLOATS = 12;

/** A flame: the piece it burns at, half its width and its length (elmos), its colour. */
export type Jet = readonly [
  piece: string,
  halfWidth: number,
  length: number,
  red: number,
  green: number,
  blue: number,
];

/** By unit name. */
export type JetTable = Readonly<Record<string, readonly Jet[]>>;

/** What the flames need of the units. */
export interface JetUnits {
  readonly mirror: UnitMirror;
  readonly poses: PoseSource;
  readonly palette: PaletteStore;
  /** Whether unit `id` is in sight, drawn as its model and not cloaked. */
  shown(id: number): boolean;
}

interface Flame {
  piece: number; // its place in the model
  halfWidth: number;
  length: number;
  colour: readonly number[];
}

const NO_FLAMES: readonly Flame[] = [];
const SCAVENGERS = /_scav$/;
const SCAVENGER_COLOUR = [0.6, 0.12, 0.7] as const;
const STRETCH = { perSpeed: 0.5, least: 0.66, most: 2 };

export class Jets implements Growable {
  data = new Float32Array(MIN_SLOTS * JET_FLOATS);
  count = 0;
  private table: JetTable = {};
  private defs: readonly (UnitDefInfo | undefined)[] = [];
  private readonly pieces: (readonly string[] | undefined)[] = []; // by definition, once its model is in
  private flames: (readonly Flame[])[] = [];
  private readonly place = new Float32Array(8);
  private readonly start = new Float32Array(3);
  private readonly back = new Float32Array(3);
  private readonly stretch = new Float32Array(1); // of the unit's flames: as an argument it would allocate

  reserve(slots: number): void {
    this.data = grown(this.data, slots, JET_FLOATS);
  }

  /** Which units have flames; none is drawn before. */
  setTable(table: JetTable): void {
    this.table = table;
    this.match();
  }

  setDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.defs = defs;
    this.match();
  }

  /** Definition `def`'s model is in: its pieces' names. */
  modelLoaded(def: number, pieceNames: readonly string[]): void {
    this.pieces[def] = pieceNames;
    this.flames[def] = this.flamesOfDef(this.defs[def], def);
  }

  /** Makes room for the flames of all the units there are. */
  reserveFor(mirror: UnitMirror): void {
    let flames = 0;
    for (let i = 0; i < mirror.count; i++)
      flames += this.flamesOf(mirror.def[mirror.ids[i] as number] as number).length;
    this.reserve(flames);
  }

  /** The flames at the time drawn, `alpha` of the way between the mirror's two frames. */
  build(units: JetUnits, alpha: number): void {
    const { mirror } = units;
    this.count = 0;
    for (let i = 0; i < mirror.count; i++) {
      const id = mirror.ids[i] as number;
      const flames = this.flamesOf(mirror.def[id] as number);
      if (flames.length > 0 && burns(mirror, id) && units.shown(id))
        this.putUnit(units, id, flames, alpha);
    }
  }

  private flamesOf(def: number): readonly Flame[] {
    return this.flames[def] ?? NO_FLAMES;
  }

  private match(): void {
    this.flames = this.defs.map((def, id) => this.flamesOfDef(def, id));
  }

  private flamesOfDef(def: UnitDefInfo | undefined, id: number): readonly Flame[] {
    const pieces = this.pieces[id];
    return def && pieces ? this.flamesFor(def.name.toLowerCase(), pieces) : NO_FLAMES;
  }

  private flamesFor(name: string, pieces: readonly string[]): readonly Flame[] {
    const own = name.replace(SCAVENGERS, "");
    if (!Object.hasOwn(this.table, own)) return NO_FLAMES;
    return (this.table[own] as readonly Jet[])
      .map(([piece, halfWidth, length, ...colour]) => ({
        piece: pieces.indexOf(piece),
        halfWidth,
        length,
        colour: own === name ? colour : SCAVENGER_COLOUR,
      }))
      .filter(({ piece }) => piece >= 0);
  }

  private putUnit(units: JetUnits, id: number, flames: readonly Flame[], alpha: number): void {
    const { mirror, poses, palette } = units;
    const base = poses.baseOf(id, mirror.def[id] as number);
    if (base < 0) return;
    mirror.interpolate(id, alpha, this.place, 0);
    this.stretch[0] = stretchOf(mirror, id);
    for (const flame of flames) {
      this.readPiece(palette.data, (base + flame.piece) * PALETTE_FLOATS, alpha);
      this.put(flame);
    }
  }

  // Where the piece at `at` of the palette is in its model, and where its back points.
  private readPiece(palette: Float32Array, at: number, alpha: number): void {
    const next = at + TRANSFORM_FLOATS;
    for (let k = 0; k < 3; k++) {
      this.start[k] = mix(palette[at + 4 + k] as number, palette[next + 4 + k] as number, alpha);
      this.back[k] = mix(backOf(palette, at, k), backOf(palette, next, k), alpha);
    }
  }

  private put({ halfWidth, length, colour }: Flame): void {
    const { data, place } = this;
    const o = this.count * JET_FLOATS;
    if (o + JET_FLOATS > data.length) return;
    this.count++;
    rotate(place, 3, this.start, data, o);
    rotate(place, 3, this.back, data, o + 4);
    for (let k = 0; k < 3; k++) {
      data[o + k] = (data[o + k] as number) + (place[k] as number);
      data[o + 8 + k] = colour[k] as number;
    }
    data[o + 3] = halfWidth;
    data[o + 7] = length * (this.stretch[0] as number);
  }
}

// Built and not on its way down: a crashing aircraft has no health left.
const burns = (mirror: UnitMirror, id: number) =>
  (mirror.built[id] as number) >= 1 && (mirror.health[id] as number) > 0;

function stretchOf(mirror: UnitMirror, id: number): number {
  const y = id * 4 + 1;
  const rise = ((mirror.current[y] as number) - (mirror.previous[y] as number)) / mirror.step;
  return clamp(1 + rise * STRETCH.perSpeed, STRETCH.least, STRETCH.most);
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// Coordinate k of -z turned by the quaternion at q[at .. at + 4).
function backOf(q: Float32Array, at: number, k: number): number {
  const x = q[at] as number;
  const y = q[at + 1] as number;
  const z = q[at + 2] as number;
  const w = q[at + 3] as number;
  if (k === 0) return -2 * (x * z + w * y);
  if (k === 1) return -2 * (y * z - w * x);
  return 2 * (x * x + y * y) - 1;
}
