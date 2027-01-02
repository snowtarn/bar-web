// The glowing orbs in fusion reactors, junos and shield generators, as BAR's Orb Effects GL4 widget
// draws them (luaui/Widgets/gfx_orb_effects_gl4.lua). Which unit has which orb the page says (a table
// made from BAR's). None while the unit is being built, cloaked or out of sight. The shaders are
// orb.wgsl, orb.vert and orb.frag.
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import { rotate } from "../math/rotate.ts";
import { PALETTE_FLOATS, type PaletteStore } from "../models/palette-store.ts";
import { TRANSFORM_FLOATS } from "../models/pieces.ts";
import { nlerp } from "../reader/orientation.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import type { PoseSource } from "../units/unit-batches.ts";
import type { UnitMirror } from "../units/unit-mirror.ts";

/** Floats per orb: its middle, its radius; its rim's colour, its unit's damage (negative for a solar hub, minus the opening); its heart's colour, its phase. */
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
  readonly poses: PoseSource;
  readonly palette: PaletteStore;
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
  private readonly pieces: (readonly string[] | undefined)[] = [];
  private hubs: ({ fan: number; door: number } | undefined)[] = [];
  private readonly turn = new Float32Array(4);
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
    this.hubs = defs.map((_, id) => this.hubOf(id));
    this.match();
  }

  /** Whether this model adds solar hubs to the current frame. */
  modelLoaded(def: number, pieces: readonly string[]): boolean {
    this.pieces[def] = pieces;
    this.hubs[def] = this.hubOf(def);
    return this.hubs[def] !== undefined;
  }

  /** A Cortex collector exposes the fan as the first panel turns from horizontal to vertical. */
  private hubOf(def: number) {
    const pieces = this.pieces[def];
    const name = this.defs[def]?.name.toLowerCase().replace(SCAVENGERS, "");
    if (!pieces || name !== "corsolar") return undefined;
    const fan = pieces.findIndex((piece) => piece.toLowerCase() === "fan");
    const door = pieces.findIndex((piece) => piece.toLowerCase() === "d1");
    return fan >= 0 && door >= 0 ? { fan, door } : undefined;
  }

  /** Makes room for the orbs of all the units there are. */
  reserveFor(mirror: UnitMirror): void {
    let orbs = 0;
    for (let i = 0; i < mirror.count; i++) {
      const def = mirror.def[mirror.ids[i] as number] as number;
      if (this.byDef[def] || this.hubs[def]) orbs++;
    }
    this.reserve(orbs);
  }

  /** The orbs at the time drawn, `alpha` of the way between the mirror's two frames. */
  build(units: OrbUnits, alpha: number): void {
    const { mirror } = units;
    this.count = 0;
    for (let i = 0; i < mirror.count; i++) {
      const id = mirror.ids[i] as number;
      const def = mirror.def[id] as number;
      const orb = this.byDef[def];
      const hub = this.hubs[def];
      if ((!orb && !hub) || (mirror.built[id] as number) < 1 || !units.shown(id)) continue;
      if (hub) this.putHub(units, id, def, hub.fan, hub.door, alpha);
      else if (orb) this.put(units, id, orb, alpha);
    }
  }

  private putHub(
    { mirror, poses, palette, colourOf }: OrbUnits,
    id: number,
    def: number,
    fan: number,
    door: number,
    alpha: number,
  ): void {
    const base = poses.baseOf(id, def);
    if (base < 0) return;
    const d = palette.data;
    const panel = (base + door) * PALETTE_FLOATS;
    nlerp(d, panel, d, panel + TRANSFORM_FLOATS, alpha, this.turn, 0);
    // The vertical component of the rotated up vector ignores the panel's simultaneous yaw.
    const x = this.turn[0] as number;
    const z = this.turn[2] as number;
    const open = 1 - Math.abs(1 - 2 * (x * x + z * z));
    if (open <= 0.05) return;
    const at = (base + fan) * PALETTE_FLOATS;
    if (d[at + TRANSFORM_FLOATS + 7]) return;
    for (let k = 0; k < 3; k++) {
      const from = d[at + 4 + k] as number;
      this.middle[k] = from + ((d[at + TRANSFORM_FLOATS + 4 + k] as number) - from) * alpha;
    }
    this.middle[1] = (this.middle[1] as number) + 5;
    const o = this.count * ORB_FLOATS;
    if (o + ORB_FLOATS > this.data.length) return;
    this.count++;
    mirror.interpolate(id, alpha, this.place, 0);
    rotate(this.place, 3, this.middle, this.data, o);
    const team = colourOf(mirror.team[id] as number);
    for (let k = 0; k < 3; k++) {
      this.data[o + k] = (this.data[o + k] as number) + (this.place[k] as number);
      this.data[o + 4 + k] = team[k] as number;
    }
    this.data[o + 3] = 12;
    this.data[o + 7] = -open;
    this.data.fill(0, o + 8, o + ORB_FLOATS);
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
