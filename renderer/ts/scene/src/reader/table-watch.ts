// A table of the render interface (unit definitions, teams, ...) read again
// whenever its sequence changed: not while it is odd (being written), and not
// remembered as read until a read succeeded. Made once per table, so polling
// it every frame allocates nothing.
import type { InterfaceReader } from "./interface-reader.ts";
import type {
  FeatureDefInfo,
  IconTypeInfo,
  TeamInfo,
  UnitDefInfo,
  WeaponDefInfo,
} from "./records.ts";

export class TableWatch<T> {
  private readonly sequence: () => number;
  private readonly read: () => T | null;
  private known = -1;

  constructor(sequence: () => number, read: () => T | null) {
    this.sequence = sequence;
    this.read = read;
  }

  /** The table if it changed since the last successful read, else null. */
  poll(): T | null {
    const sequence = this.sequence();
    if (sequence === this.known || (sequence & 1) !== 0) return null;
    const table = this.read();
    if (table !== null) this.known = sequence;
    return table;
  }
}

/** The renderer's tables, each watched. */
export interface TableWatches {
  unitDefs: TableWatch<UnitDefInfo[]>;
  iconTypes: TableWatch<IconTypeInfo[]>;
  weaponDefs: TableWatch<WeaponDefInfo[]>;
  featureDefs: TableWatch<FeatureDefInfo[]>;
  teams: TableWatch<TeamInfo[]>;
}

export function tableWatches(reader: InterfaceReader): TableWatches {
  return {
    unitDefs: new TableWatch(
      () => reader.unitDefsSequence,
      () => reader.readUnitDefs(),
    ),
    iconTypes: new TableWatch(
      () => reader.iconTypesSequence,
      () => reader.readIconTypes(),
    ),
    weaponDefs: new TableWatch(
      () => reader.weaponDefsSequence,
      () => reader.readWeaponDefs(),
    ),
    featureDefs: new TableWatch(
      () => reader.featureDefsSequence,
      () => reader.readFeatureDefs(),
    ),
    teams: new TableWatch(
      () => reader.teamsSequence,
      () => reader.readTeams(),
    ),
  };
}
