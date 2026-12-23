// How a unit is drawn in one ally team's view, from the engine's
// line-of-sight status of the unit for that ally team (the view's unit flags):
// the engine's rules as this renderer reproduces them.
//   - its own ally team's units, and units in its line of sight: as they are;
//   - units only in its radar: a radar blip, at the position its radar error
//     gives, as the unit's icon if the team knows its type (seen before and in
//     radar ever since: LOS_PREVLOS and LOS_CONTRADAR), else the default icon;
//   - buildings that leave a ghost and were seen before: drawn where they are
//     (they do not move), as their model;
//   - anything else: not drawn.
import { NO_ALLY_TEAM, ViewFlags } from "../reader/layout.ts";
import type { ViewCopy } from "../reader/view-copy.ts";

export const Seen = { Visible: 0, Hidden: 1, Radar: 2, Ghost: 3 } as const;

/** What the batches need to know of the view (TeamView has it). */
export interface Visibility {
  /** Seen.* for unit `id` of `team`. */
  modeOf(id: number, team: number): number;
  /** The radar error of unit `id` into out[at .. at + 3); false if it has none. */
  radarError(id: number, out: Float32Array, at: number): boolean;
  /** Whether the view knows the type of radar contact `id` (draw its own icon). */
  knowsType(id: number): boolean;
  /** Whether all of team `team` is shown, as its own side sees it. */
  owns(team: number): boolean;
}

export const FULL_VIEW: Visibility = {
  modeOf: () => Seen.Visible,
  radarError: () => false,
  knowsType: () => true,
  owns: () => true,
};

/** No unit is drawn (a dump drawn without its units). */
export const NO_UNITS: Visibility = {
  modeOf: () => Seen.Hidden,
  radarError: () => false,
  knowsType: () => false,
  owns: () => false,
};

/** The rule for one unit's flags; `allied`: the unit is of the viewed ally team. */
export function seenAs(flags: number, allied: boolean): number {
  if (allied || (flags & ViewFlags.Los) !== 0) return Seen.Visible;
  if ((flags & ViewFlags.Radar) !== 0) return Seen.Radar;
  if (
    (flags & (ViewFlags.PrevLos | ViewFlags.LeavesGhost)) ===
    (ViewFlags.PrevLos | ViewFlags.LeavesGhost)
  )
    return Seen.Ghost;
  return Seen.Hidden;
}

/** The view a renderer shows: the engine side's view copy and the teams' ally teams. */
export class TeamView implements Visibility {
  private readonly view: ViewCopy;
  private allyOfTeam = new Int32Array(0);

  constructor(view: ViewCopy) {
    this.view = view;
  }

  /** The ally team of each team id (from the team table). */
  setAllyTeams(allyTeams: readonly number[]): void {
    this.allyOfTeam = Int32Array.from(allyTeams);
  }

  get active(): boolean {
    return this.view.active;
  }

  get allyTeam(): number {
    return this.view.active ? this.view.allyTeam : NO_ALLY_TEAM;
  }

  /** Whether team `team` is of the ally team shown. */
  allied(team: number): boolean {
    return this.allyOfTeam[team] === this.view.allyTeam;
  }

  /** Whether all that team `team` does is shown: it is of the ally team shown, or no view is. */
  owns(team: number): boolean {
    return !this.view.active || this.allied(team);
  }

  modeOf(id: number, team: number): number {
    if (!this.view.active) return Seen.Visible;
    return seenAs(this.view.flags[id] as number, this.allied(team));
  }

  radarError(id: number, out: Float32Array, at: number): boolean {
    return this.view.radarError(id, out, at);
  }

  knowsType(id: number): boolean {
    const known = ViewFlags.PrevLos | ViewFlags.ContRadar;
    return ((this.view.flags[id] as number) & known) === known;
  }
}
