// How far each unit is paralysed, from changes in the details track: what LuaUI tells the page
// where the engine runs. Only paralysed units stay in the map.
import type { UnitState } from "../../../scene/dist/index.js";
import { DetailsAnswer as A } from "../../../scene/dist/interface.js";
import type { DetailsFrame } from "./details-track.ts";

/** Paralyse damage as a share of the maximum health, of a unit's details. */
function paralysisOf(bytes: Uint8Array): number {
  const row = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const most = row.getFloat32(A.maxHealth - A.status, true);
  return most > 0 ? row.getFloat32(A.paralyzeDamage - A.status, true) / most : 0;
}

export class UnitReports {
  private readonly paralysed = new Map<number, number>();
  private latest: UnitState[] | null = null;

  reset(): void {
    this.paralysed.clear();
    this.latest = null;
  }

  apply(frame: DetailsFrame): void {
    for (const { id, bytes } of frame.units) this.note(id, paralysisOf(bytes));
    for (const id of frame.gone) this.note(id, 0);
  }

  private note(id: number, paralysis: number): void {
    if ((this.paralysed.get(id) ?? 0) === paralysis) return;
    if (paralysis > 0) this.paralysed.set(id, paralysis);
    else this.paralysed.delete(id);
    this.latest = null;
  }

  /** The paralysed units: the same array until one changes. */
  states(): UnitState[] {
    this.latest ??= [...this.paralysed].map(([id, paralysis]) => ({
      id,
      paralysis,
      cloaked: false,
    }));
    return this.latest;
  }
}
