// Tells when what the shown team was taken to see has to be looked at again: another
// team's view is shown (or none), or time jumped and the first grid since has come.

import { NO_ALLY_TEAM } from "../reader/layout.ts";

/** What the shown ally team is shown of what happens: its own doings, and what is in its sight. */
export interface ShownSight {
  /** The ally team, NO_ALLY_TEAM for everyone's view. */
  readonly allyTeam: number;
  /** Whether it sees a place now. */
  sees(x: number, z: number): boolean;
  /** Whether `team` is of it. */
  owns(team: number): boolean;
}

/** No team's view is shown: everything is. */
export const FULL_SIGHT: ShownSight = {
  allyTeam: NO_ALLY_TEAM,
  sees: () => true,
  owns: () => true,
};

/** What the watch reads of the view (view-copy.ts ViewCopy). */
export interface WatchedView {
  readonly allyTeam: number;
  readonly gridActive: boolean;
  readonly gridCopies: number;
}

export class SightWatch {
  private shown = NO_ALLY_TEAM;
  private outdated = false; // the grid is from before a jump in time
  private copies = 0;

  /** Time did not follow on: the next grid says anew what is seen. */
  restart(view: WatchedView): void {
    this.outdated = true;
    this.copies = view.gridCopies;
  }

  /** Whether time jumped and the first grid since has not come. */
  get awaitsGrid(): boolean {
    return this.outdated;
  }

  /** Whether to look again; once for each reason. */
  changed(view: WatchedView): boolean {
    const shown = view.gridActive ? view.allyTeam : NO_ALLY_TEAM;
    const renewed = this.outdated && view.gridCopies !== this.copies;
    if (renewed) this.outdated = false;
    if (shown === this.shown && !renewed) return false;
    this.shown = shown;
    return true;
  }
}
