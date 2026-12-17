// The rarely changing tables the passes read, as plain arrays made from the
// interface's tables (definitions, teams, weapons). Each carries a version
// that changes when it is replaced, so a backend uploads it only then.

import { weaponLook } from "../effects/weapon-looks.ts";
import type { FeatureDefInfo, UnitDefInfo, WeaponDefInfo } from "../reader/records.ts";
import { shapeSizes } from "../units/feature-batches.ts";
import { TEAM_COLOURS } from "./palette.ts";

/** Team colours drawn (rgb, 1 per team; the shaders index them modulo this). */
export const MAX_TEAMS = 256;

/** Floats per weapon definition (weaponData). */
export const WEAPON_FLOATS = 16;
const DEFAULT_BOX = [16, 24, 16]; // half width, height, half length (world units) of an unknown definition

// Half width, height, half length per definition id (4 floats each).
export function unitSizes(defs: readonly UnitDefInfo[]): Float32Array {
  const sizes = new Float32Array(Math.max(1, defs.length) * 4);
  for (let id = 0; id < sizes.length / 4; id++) {
    const def = defs[id];
    const known = def?.present && def.footprintX > 0;
    const height = def?.modelKnown && def.height > 0 ? def.height : DEFAULT_BOX[1];
    sizes.set(
      known
        ? [def.footprintX / 2, height, def.footprintZ / 2, 0]
        : [DEFAULT_BOX[0], DEFAULT_BOX[1], DEFAULT_BOX[2], 0],
      id * 4,
    );
  }
  return sizes;
}

// Colour and sizes per weapon definition id: rgb, size; thickness, damage radius,
// kind, and 1 for a harmless weapon, whose events draw no effect; then its look
// (weapon-looks.ts): flame length, flame half width, glow size, trail; smoke
// time, smoke growth, smoke tone, smoke opacity.
export function weaponData(defs: readonly WeaponDefInfo[]): Float32Array {
  const count = defs.reduce((n, def) => Math.max(n, def.id + 1), 1);
  const data = new Float32Array(count * WEAPON_FLOATS);
  for (const def of defs) {
    if (!def.present) continue;
    const look = weaponLook(def);
    data.set(
      [
        ...def.colour,
        def.size,
        def.thickness,
        def.areaOfEffect,
        def.kind,
        def.harmless ? 1 : 0,
        look.flameLength,
        look.flameWidth,
        look.glowSize,
        look.trail,
        look.smokeTime,
        look.smokeSize,
        look.smokeTone,
        look.smokeOpacity,
      ],
      def.id * WEAPON_FLOATS,
    );
  }
  return data;
}

// The teams' colours, 4 floats each (rgb, 1), for MAX_TEAMS teams.
export function teamColours(colours: readonly (readonly number[])[]): Float32Array {
  const data = new Float32Array(MAX_TEAMS * 4);
  colours.slice(0, MAX_TEAMS).forEach((c, i) => {
    data.set([c[0] ?? 0, c[1] ?? 0, c[2] ?? 0, 1], i * 4);
  });
  return data;
}

/** An array that is replaced, not changed in place; version counts the replacements. */
export class Versioned<T> {
  data: T;
  version = 0;

  constructor(data: T) {
    this.data = data;
  }

  set(data: T): void {
    this.data = data;
    this.version++;
  }
}

/** The tables as the passes read them, from the interface's tables as last read. */
export class DrawTables {
  /** Box sizes by unit definition (unitSizes). */
  readonly unitSizes = new Versioned<Float32Array>(unitSizes([]));
  /** Team colours (teamColours). */
  readonly teamColours = new Versioned<Float32Array>(teamColours(TEAM_COLOURS));
  /** How features without a model are drawn, by feature definition (shapeSizes). */
  readonly featureSizes = new Versioned<Float32Array>(new Float32Array(4));
  /** Colour and sizes by weapon definition (weaponData). */
  readonly weapons = new Versioned<Float32Array>(weaponData([]));
  /** 1 for the unit definitions whose units cast a blob shadow: the mobile ones. */
  blobCasts = new Uint8Array(0);

  setUnitDefs(defs: readonly UnitDefInfo[]): void {
    this.blobCasts = Uint8Array.from(defs, (d) => (d?.present && !d.building ? 1 : 0));
    this.unitSizes.set(unitSizes(defs));
  }

  setTeamColours(colours: readonly (readonly number[])[]): void {
    this.teamColours.set(teamColours(colours));
  }

  setFeatureDefs(defs: readonly FeatureDefInfo[]): void {
    this.featureSizes.set(shapeSizes(defs));
  }

  setWeaponDefs(defs: readonly WeaponDefInfo[]): void {
    this.weapons.set(weaponData(defs));
  }
}

/** The versions of the tables a backend last uploaded. */
export class TableVersions {
  private readonly versions = new Map<Versioned<unknown>, number>();

  /** Whether `table` changed since the last take of it (true the first time). */
  take(table: Versioned<unknown>): boolean {
    if (this.versions.get(table) === table.version) return false;
    this.versions.set(table, table.version);
    return true;
  }
}
