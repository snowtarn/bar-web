// The unit types' names, each given with the first frame that has a unit of the type, as the
// recorder gives them: a format 6 recording has them all in its header, without a frame.
import { UnitRecord } from "../../../../renderer/ts/scene/dist/interface.js";
import type { DefNames } from "../../../../renderer/ts/stream/src/format/header.ts";

const WORDS = UnitRecord.bytes / 4;
const TYPE = UnitRecord.unitDefId / 4;

export class NamesOnSight {
  private readonly unseen: Map<number, DefNames>;

  constructor(names: DefNames[]) {
    this.unseen = new Map(names.map((n) => [n.def, n]));
  }

  /** The names of the types that are new in a frame with these unit records. */
  of(units: Uint32Array): DefNames[] {
    const found: DefNames[] = [];
    for (let at = TYPE; at < units.length; at += WORDS) {
      const type = (units[at] as number) & 0xffff;
      const names = this.unseen.get(type);
      if (!names) continue;
      found.push(names);
      this.unseen.delete(type);
    }
    return found;
  }

  /** Fails if a type had no unit: its names would be lost. */
  finish(): void {
    if (this.unseen.size > 0)
      throw new Error(`names of unit types without a unit: ${[...this.unseen.keys()].join(", ")}`);
  }
}
