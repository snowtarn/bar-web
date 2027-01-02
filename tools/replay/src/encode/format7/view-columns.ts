// What each side sees as columns. In them frame 0 is the state at the chunk's start and the chunk's
// own frames count from 1.
import type { ColumnWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import { ERROR } from "../../../../../renderer/ts/stream/src/format7/view.ts";
import {
  type ViewFrame,
  ViewState,
  type ViewTeamChange,
} from "../../../../../renderer/ts/stream/src/tracks/view-track.ts";
import { joined } from "../../common/bytes.ts";
import type { Approximation } from "./approximation.ts";
import { putSteady } from "./steady.ts";

const CONTACT_WORDS = 4; // unit, error x, y, z

interface Contact {
  team: number;
  unit: number;
  from: number;
  to: number; // 0: it stays
  errors: number[][]; // by axis, a value a frame
}

export class ViewCollector {
  private readonly state: ViewState;
  private readonly step: number;
  private seen: { frame: number; team: number; unit: number; flags: number }[] = [];
  private grids: { frame: number; team: number; cells: Uint8Array }[] = [];
  private contacts: Contact[] = [];
  private there: Map<number, Contact>[] = []; // by side and unit
  private readonly lastGrid = new Map<number, Uint8Array>();
  private slot = 0;

  constructor(maxUnits: number, allyTeams: number, a: Approximation) {
    this.state = new ViewState(maxUnits, allyTeams);
    this.step = a.radarError;
  }

  start(): void {
    this.seen = [];
    this.grids = [];
    this.contacts = [];
    this.there = this.state.teams.map(() => new Map());
    this.lastGrid.clear();
    this.slot = 0;
    this.note(this.state.asChanges(0));
  }

  add(f: ViewFrame): void {
    this.state.apply(f);
    this.note(f);
  }

  private note(f: ViewFrame): void {
    for (const team of f.teams) {
      if (team.flags) this.noteFlags(team.allyTeam, team.flags);
      if (team.grid) this.noteGrid(team.allyTeam, team.grid);
      if (team.radar) this.noteContacts(team, team.radar);
    }
    for (const team of this.there) for (const c of team.values()) this.keep(c);
    this.slot++;
  }

  private noteFlags(team: number, pairs: Uint32Array): void {
    for (let i = 0; i + 1 < pairs.length; i += 2)
      this.seen.push({
        frame: this.slot,
        team,
        unit: pairs[i] as number,
        flags: pairs[i + 1] as number,
      });
  }

  private noteGrid(team: number, grid: Uint8Array): void {
    const before = this.lastGrid.get(team);
    const cells = grid.map((cell, i) => cell ^ (before?.[i] ?? 0));
    this.grids.push({ frame: this.slot, team, cells });
    this.lastGrid.set(team, grid);
  }

  private noteContacts({ allyTeam }: ViewTeamChange, radar: Uint32Array): void {
    const there = this.there[allyTeam];
    if (!there) return;
    const floats = new Float32Array(radar.buffer, radar.byteOffset, radar.length);
    const now = new Set<number>();
    for (let at = 0; at < radar.length; at += CONTACT_WORDS) {
      const unit = radar[at] as number;
      now.add(unit);
      const contact = there.get(unit) ?? this.begin(allyTeam, unit);
      there.set(unit, contact);
      contact.errors.forEach((e, k) => {
        e[this.slot - contact.from] = Math.round((floats[at + 1 + k] as number) / this.step);
      });
    }
    for (const [unit, contact] of there)
      if (!now.has(unit)) {
        contact.to = this.slot;
        there.delete(unit);
      }
  }

  private begin(team: number, unit: number): Contact {
    const contact = { team, unit, from: this.slot, to: 0, errors: ERROR.map(() => []) };
    this.contacts.push(contact);
    return contact;
  }

  /** A contact that is not listed again stays where it is. */
  private keep(c: Contact): void {
    const t = this.slot - c.from;
    for (const e of c.errors) if (e.length === t) e.push(e[t - 1] as number);
  }

  finish(c: ColumnWriter): void {
    for (const k of ["frame", "team", "unit", "flags"] as const)
      c.put(
        `seen.${k}`,
        this.seen.map((s) => s[k]),
      );
    for (const k of ["frame", "team"] as const)
      c.put(
        `grid.${k}`,
        this.grids.map((g) => g[k]),
      );
    c.put("grid.cells", joined(this.grids.map((g) => g.cells)));
    const rows = this.contacts.sort(
      (a, b) => a.team - b.team || a.unit - b.unit || a.from - b.from,
    );
    c.put(
      "contact.team",
      rows.map((r) => r.team),
    );
    c.put(
      "contact.unit",
      rows.map((r) => r.unit),
    );
    c.put(
      "contact.made",
      rows.map((r) => r.from),
    );
    c.put(
      "contact.gone",
      rows.map((r) => r.to),
    );
    const courses = rows.map((r) => ({
      from: r.from,
      courses: r.errors.map((e) => Float64Array.from(e)),
    }));
    putSteady(c, "contact", "move", ERROR, courses);
  }
}
