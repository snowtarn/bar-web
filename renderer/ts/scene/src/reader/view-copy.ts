// The renderer's copy of the view: which ally team's line of sight the
// engine side publishes, each unit's flags for it, its grid and the radar
// contacts' position errors. The per-unit arrays grow with the largest unit id
// seen (growth.ts); InterfaceReader.readView fills them when their sequences
// change, and again after they grew.
import { type Growable, grown } from "../frame/growth.ts";
import { clamp } from "../math/clamp.ts";
import { NO_ALLY_TEAM, ViewFlags } from "./layout.ts";

export class ViewCopy implements Growable {
  allyTeam = NO_ALLY_TEAM; // as the status says
  sinceFrame = -1;
  statusSequence = 0;
  /** By unit id: the ViewFlags byte (meaningful for live units only). */
  flags: Uint8Array;
  flagsSequence = 0;
  flagsFrame = -1;
  flagsAllyTeam = NO_ALLY_TEAM;
  /** Cells, rows along z (GridBits). */
  grid: Uint8Array;
  /** Where the next grid is copied: it becomes `grid` once it is whole (takeGrid). */
  nextGrid: Uint8Array;
  readonly gridWidth: number;
  readonly gridHeight: number;
  readonly gridCellSize: number;
  gridSequence = 0;
  gridFrame = -1;
  gridAllyTeam = NO_ALLY_TEAM;
  /** Grid copies taken so far (the renderer uploads a new one when this changes). */
  gridCopies = 0;
  /** By unit id: the radar error (x, y, z), valid where radarStamp is radarCopies. */
  radarErrors: Float32Array;
  radarStamp: Uint32Array;
  radarCount = 0;
  radarSequence = 0;
  radarFrame = -1;
  radarAllyTeam = NO_ALLY_TEAM;
  radarCopies = 0;

  constructor(slots: number, gridWidth: number, gridHeight: number, gridCellSize: number) {
    this.flags = new Uint8Array(slots);
    this.grid = new Uint8Array(gridWidth * gridHeight);
    this.nextGrid = new Uint8Array(gridWidth * gridHeight);
    this.gridWidth = gridWidth;
    this.gridHeight = gridHeight;
    this.gridCellSize = gridCellSize;
    this.radarErrors = new Float32Array(slots * 3);
    this.radarStamp = new Uint32Array(slots);
  }

  /** Makes room for unit ids below `slots`; the parts are read again, as the new room is empty. */
  reserve(slots: number): void {
    if (this.flags.length >= slots) return;
    this.flags = grown(this.flags, slots);
    this.radarErrors = grown(this.radarErrors, slots, 3);
    this.radarStamp = grown(this.radarStamp, slots);
    this.flagsSequence = 0;
    this.radarSequence = 0;
  }

  /** `nextGrid` holds a whole grid: it is the grid from now on. */
  takeGrid(): void {
    [this.grid, this.nextGrid] = [this.nextGrid, this.grid];
    this.gridCopies++;
  }

  /** Whether a view is shown and its unit flags are for it. */
  get active(): boolean {
    return this.allyTeam !== NO_ALLY_TEAM && this.flagsAllyTeam === this.allyTeam;
  }

  /** Whether the grid is the shown view's. */
  get gridActive(): boolean {
    return this.allyTeam !== NO_ALLY_TEAM && this.gridAllyTeam === this.allyTeam;
  }

  /** The radar error of unit `id` into out[at .. at + 3); false if it has none now. */
  radarError(id: number, out: Float32Array, at: number): boolean {
    if (this.radarAllyTeam !== this.allyTeam || this.radarStamp[id] !== this.radarCopies)
      return false;
    out[at] = this.radarErrors[id * 3] as number;
    out[at + 1] = this.radarErrors[id * 3 + 1] as number;
    out[at + 2] = this.radarErrors[id * 3 + 2] as number;
    return true;
  }

  /** The grid cell at world (x, z); off the map the nearest one, as the engine has it (LosMap.h). */
  cellAt(x: number, z: number): number {
    const i = clamp(Math.floor(x / this.gridCellSize), 0, this.gridWidth - 1);
    const j = clamp(Math.floor(z / this.gridCellSize), 0, this.gridHeight - 1);
    return this.grid[j * this.gridWidth + i] as number;
  }
}

export const isSeen = (flags: number) => (flags & ViewFlags.Los) !== 0;
