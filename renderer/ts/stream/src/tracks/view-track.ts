// Every ally team's view as a recording has it (format7/view.ts reads it): for each ally team the
// view flags of each unit id (a byte), its line-of-sight grid (made every 15 frames) and its radar
// contacts' position errors, as what changes. A player publishes one ally team's part of it into
// the block's view (on-request.ts), as the engine side does for the team a renderer asks for.

export interface ViewTeamChange {
  allyTeam: number;
  flags: Uint32Array | null; // (id, flags) pairs
  grid: Uint8Array | null; // the new grid
  radar: Uint32Array | null; // the new list of radar contacts, a record each (id, error x, y, z)
}

export interface ViewFrame {
  frame: number;
  teams: ViewTeamChange[]; // only teams with a change
}

interface ViewTeam {
  flags: Uint8Array; // per unit id
  grid: Uint8Array | null;
  radar: Uint32Array;
}

// Every ally team's view as of some frame.
export class ViewState {
  readonly teams: ViewTeam[];

  constructor(maxUnits: number, allyTeams: number) {
    this.teams = Array.from({ length: allyTeams }, () => ({
      flags: new Uint8Array(maxUnits),
      grid: null,
      radar: new Uint32Array(0),
    }));
  }

  get maxUnits(): number {
    return this.teams[0]?.flags.length ?? 0;
  }

  apply(f: ViewFrame): void {
    for (const change of f.teams) {
      const team = this.teams[change.allyTeam];
      if (!team) continue;
      const pairs = change.flags;
      if (pairs)
        for (let i = 0; i + 1 < pairs.length; i += 2)
          if ((pairs[i] as number) < team.flags.length)
            team.flags[pairs[i] as number] = pairs[i + 1] as number;
      if (change.grid) team.grid = change.grid;
      if (change.radar) team.radar = change.radar;
    }
  }

  // The whole state as changes from nothing (a chunk's start).
  asChanges(frame: number): ViewFrame {
    return {
      frame,
      teams: this.teams.map((team, allyTeam) => {
        const pairs: number[] = [];
        team.flags.forEach((value, id) => {
          if (value !== 0) pairs.push(id, value);
        });
        return {
          allyTeam,
          flags: Uint32Array.from(pairs),
          grid: team.grid,
          radar: team.radar,
        };
      }),
    };
  }
}
