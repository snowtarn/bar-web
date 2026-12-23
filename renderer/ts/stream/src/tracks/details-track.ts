// Every unit's details as a recording has them (format7/details.ts reads them): what a details
// answer says of a unit (status to the end of the fixed part, then its commands), as what changes.
// A player answers the renderer's details request from it (on-request.ts).

// A unit definition's humanName, tooltip and buildPic, as in a details answer.
export interface DefNames {
  def: number;
  bytes: Uint8Array;
}

export interface UnitDetails {
  id: number;
  bytes: Uint8Array; // a DetailsAnswer's bytes from `status` to its names, then its commands
}

export interface DetailsFrame {
  frame: number;
  units: UnitDetails[];
  gone: number[]; // units destroyed in this frame
  names?: DefNames[]; // of the unit types met
}

export class DetailsState {
  readonly units = new Map<number, Uint8Array>();
  readonly names = new Map<number, DefNames>(); // by definition

  apply(f: DetailsFrame): void {
    for (const n of f.names ?? []) this.names.set(n.def, n);
    for (const u of f.units) this.units.set(u.id, u.bytes);
    for (const id of f.gone) this.units.delete(id);
  }

  // The whole state as changes from nothing.
  asChanges(frame: number): DetailsFrame {
    const units = [...this.units].map(([id, bytes]) => ({ id, bytes }));
    return {
      frame,
      units,
      gone: [],
      ...(this.names.size ? { names: [...this.names.values()] } : {}),
    };
  }
}
