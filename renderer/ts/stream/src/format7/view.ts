// What each side sees, from a chunk's columns: the flags of the units, the grid of its sight, and
// its radar contacts with how far off each is shown.
import { RadarErrorRecord } from "../../../scene/dist/interface.js";
import type { StateReader } from "../tracks/track-file.ts";
import type { ViewFrame, ViewTeamChange } from "../tracks/view-track.ts";
import type { ColumnReader } from "./columns.ts";
import { atMost, MAX_ALLY_TEAMS, MAX_ENTRIES } from "./limits.ts";
import { startsOf } from "./records.ts";
import { SteadyReader } from "./steady.ts";

export const ERROR = ["x", "y", "z"];
const CONTACT_WORDS = RadarErrorRecord.bytes / 4;

/** The changes of one frame, by side. */
class Changes {
  private readonly teams = new Map<number, ViewTeamChange>();

  of(allyTeam: number): ViewTeamChange {
    atMost(MAX_ALLY_TEAMS - 1, allyTeam, "as a side's number");
    let change = this.teams.get(allyTeam);
    if (!change) {
      change = { allyTeam, flags: null, grid: null, radar: null };
      this.teams.set(allyTeam, change);
    }
    return change;
  }

  frame(frame: number): ViewFrame {
    return { frame, teams: [...this.teams.values()].sort((a, b) => a.allyTeam - b.allyTeam) };
  }
}

/** The units whose flags change; slot 0 of the frames is the state at the chunk's start. */
class SeenReader {
  private readonly starts: Uint32Array;
  private readonly teams: Uint32Array;
  private readonly units: Uint32Array;
  private readonly flags: Uint32Array;

  constructor(c: ColumnReader, slots: number) {
    this.starts = startsOf(c.values("seen.frame"), slots);
    this.teams = c.values("seen.team");
    this.units = c.values("seen.unit");
    this.flags = c.values("seen.flags");
  }

  add(slot: number, to: Changes): void {
    const [from, end] = [this.starts[slot] as number, this.starts[slot + 1] as number];
    for (let i = from; i < end; ) {
      let last = i + 1;
      while (last < end && this.teams[last] === this.teams[i]) last++;
      const pairs = new Uint32Array((last - i) * 2);
      for (let k = 0; i < last; i++, k += 2) {
        pairs[k] = this.units[i] as number;
        pairs[k + 1] = this.flags[i] as number;
      }
      to.of(this.teams[last - 1] as number).flags = pairs;
    }
  }
}

class GridReader {
  private readonly starts: Uint32Array;
  private readonly teams: Uint32Array;
  private readonly cells: Uint32Array;
  private readonly size: number;
  private readonly last = new Map<number, Uint8Array>();

  constructor(c: ColumnReader, slots: number) {
    this.starts = startsOf(c.values("grid.frame"), slots);
    this.teams = c.values("grid.team");
    this.cells = c.values("grid.cells");
    this.size = this.teams.length === 0 ? 0 : this.cells.length / this.teams.length;
  }

  add(slot: number, to: Changes): void {
    for (let i = this.starts[slot] as number; i < (this.starts[slot + 1] as number); i++) {
      const team = this.teams[i] as number;
      const grid = this.last.get(team)?.slice() ?? new Uint8Array(this.size);
      const from = i * this.size;
      for (let k = 0; k < grid.length; k++)
        grid[k] = (grid[k] as number) ^ (this.cells[from + k] as number);
      this.last.set(team, grid);
      to.of(team).grid = grid;
    }
  }
}

/** The contacts of every side: a row is a contact's life, in the order of the sides. */
class ContactsReader {
  private readonly teams: Uint32Array;
  private readonly units: Uint32Array;
  private readonly made: Uint32Array; // slots: 0 at the chunk's start
  private readonly gone: Uint32Array;
  private readonly errors: SteadyReader;

  constructor(c: ColumnReader) {
    this.teams = c.values("contact.team");
    atMost(MAX_ENTRIES, this.teams.length, "radar contacts in a chunk");
    this.units = c.filled("contact.unit", this.teams.length);
    this.made = c.filled("contact.made", this.teams.length);
    this.gone = c.filled("contact.gone", this.teams.length);
    this.errors = new SteadyReader(c, "contact", "move", ERROR, this.teams.length);
  }

  add(slot: number, to: Changes): void {
    const changed = new Set<number>();
    this.errors.next(slot, (row) => changed.add(this.teams[row] as number));
    this.teams.forEach((team, row) => {
      if (this.made[row] === slot || (slot > 0 && this.gone[row] === slot)) changed.add(team);
    });
    for (const team of changed) to.of(team).radar = this.listOf(team, slot);
  }

  private listOf(team: number, slot: number): Uint32Array {
    const rows = [...this.teams.keys()].filter((row) => this.isThere(row, team, slot));
    const out = new Uint32Array(rows.length * CONTACT_WORDS);
    const floats = new Float32Array(out.buffer);
    rows.forEach((row, i) => {
      out[i * CONTACT_WORDS] = this.units[row] as number;
      for (let k = 0; k < ERROR.length; k++)
        floats[i * CONTACT_WORDS + 1 + k] = this.errors.of(k, row);
    });
    return out;
  }

  private isThere(row: number, team: number, slot: number): boolean {
    const gone = this.gone[row] as number;
    return (
      this.teams[row] === team && (this.made[row] as number) <= slot && (gone === 0 || slot < gone)
    );
  }
}

export function viewReader(
  c: ColumnReader,
  firstFrame: number,
  count: number,
): StateReader<ViewFrame> {
  const parts = [new SeenReader(c, count + 1), new GridReader(c, count + 1), new ContactsReader(c)];
  let slot = 0;
  const next = (): ViewFrame => {
    if (slot > count) throw new Error("the view is read past the chunk's end");
    const changes = new Changes();
    for (const p of parts) p.add(slot, changes);
    return changes.frame(firstFrame - 1 + slot++);
  };
  return { firstFrame, count, start: next(), next };
}
