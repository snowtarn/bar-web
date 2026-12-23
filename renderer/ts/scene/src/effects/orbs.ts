// The glowing orbs in fusion reactors, junos and shield generators, as BAR's Orb Effects GL4 widget
// draws them (luaui/Widgets/gfx_orb_effects_gl4.lua). Which unit has which orb the page says (a table
// made from BAR's). None while the unit is being built, cloaked or out of sight. The shaders are
// orb.wgsl, orb.vert and orb.frag.
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import { rotate } from "../math/rotate.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import type { UnitMirror } from "../units/unit-mirror.ts";

/** Floats per orb: its middle, its radius; its rim's colour, its unit's damage; its heart's colour, its phase. */
export const ORB_FLOATS = 12;
/** Rings and sides of the half of the ball that is drawn. */
export const ORB_RINGS = 6;
export const ORB_SIDES = 24;

/**
 * An orb: its middle in the model and its radius (elmos), then the red, green and blue of its rim
 * and of its heart, or none: its team's.
 */
export type Orb = readonly [x: number, y: number, z: number, radius: number, ...colours: number[]];

/** By unit name. */
export type OrbTable = Readonly<Record<string, Orb>>;

/** What the orbs need of the units. */
export interface OrbUnits {
  readonly mirror: UnitMirror;
  /** Whether unit `id` is in sight, drawn as its model and not cloaked. */
  shown(id: number): boolean;
  colourOf(team: number): ArrayLike<number>;
}

const SCAVENGERS = /_scav$/;
// The widget's share of the team's colour, and what it adds to it.
const TEAM_RIM = { share: 0.45, more: 0.3 };
const TEAM_HEART = { share: 0.5, more: 0 };

export class Orbs implements Growable {
  data = new Float32Array(MIN_SLOTS * ORB_FLOATS);
  count = 0;
  private table: OrbTable = {};
  private defs: readonly (UnitDefInfo | undefined)[] = [];
  private byDef: (Orb | undefined)[] = [];
  private readonly place = new Float32Array(8);
  private readonly middle = new Float32Array(3);

  reserve(slots: number): void {
    this.data = grown(this.data, slots, ORB_FLOATS);
  }

  /** Which units have orbs; none is drawn before. */
  setTable(table: OrbTable): void {
    this.table = table;
    this.match();
  }

  setDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.defs = defs;
    this.match();
  }

  /** Makes room for the orbs of all the units there are. */
  reserveFor(mirror: UnitMirror): void {
    let orbs = 0;
    for (let i = 0; i < mirror.count; i++)
      if (this.byDef[mirror.def[mirror.ids[i] as number] as number]) orbs++;
    this.reserve(orbs);
  }

  /** The orbs at the time drawn, `alpha` of the way between the mirror's two frames. */
  build(units: OrbUnits, alpha: number): void {
    const { mirror } = units;
    this.count = 0;
    for (let i = 0; i < mirror.count; i++) {
      const id = mirror.ids[i] as number;
      const orb = this.byDef[mirror.def[id] as number];
      if (orb && (mirror.built[id] as number) >= 1 && units.shown(id))
        this.put(units, id, orb, alpha);
    }
  }

  private match(): void {
    this.byDef = this.defs.map((def) => def && this.orbOf(def.name.toLowerCase()));
  }

  private orbOf(name: string): Orb | undefined {
    const own = name.replace(SCAVENGERS, "");
    return Object.hasOwn(this.table, own) ? this.table[own] : undefined;
  }

  private put({ mirror, colourOf }: OrbUnits, id: number, orb: Orb, alpha: number): void {
    const { data, place, middle } = this;
    const o = this.count * ORB_FLOATS;
    if (o + ORB_FLOATS > data.length) return;
    this.count++;
    mirror.interpolate(id, alpha, place, 0);
    for (let k = 0; k < 3; k++) middle[k] = orb[k] as number;
    rotate(place, 3, middle, data, o);
    const own = orb.length > 4;
    const team = colourOf(mirror.team[id] as number);
    for (let k = 0; k < 3; k++) {
      data[o + k] = (data[o + k] as number) + (place[k] as number);
      data[o + 4 + k] = own ? (orb[4 + k] as number) : tinted(team, k, TEAM_RIM);
      data[o + 8 + k] = own ? (orb[7 + k] as number) : tinted(team, k, TEAM_HEART);
    }
    data[o + 3] = orb[3];
    data[o + 7] = 1 - (mirror.health[id] as number);
    data[o + 11] = (id * 0.618) % 1;
  }
}

const tinted = (team: ArrayLike<number>, k: number, by: { share: number; more: number }) =>
  (team[k] as number) * by.share + by.more;
