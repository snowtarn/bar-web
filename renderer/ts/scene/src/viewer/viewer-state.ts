// What the pages read of the renderer's state, read only: the live
// units, the shown team's sight, the live features, and what the last frame
// drew. Thin views over the frame builder's state (no copies kept); the
// pages use these instead of the builder's own arrays, so that those can
// change without the pages changing. Methods that return arrays make new
// ones: they are for pages and checks, not for the draw loop.

import type { PlaybackClock } from "../frame/playback-clock.ts";
import type { FeatureCopy } from "../reader/feature-copies.ts";
import { FEATURE_RECORD_WORDS, FeatureWord } from "../reader/layout.ts";
import { upOf } from "../reader/orientation.ts";
import type { ViewCopy } from "../reader/view-copy.ts";
import type { TerrainLod } from "../terrain/terrain-lod.ts";
import type { FeatureBatches, LiveFeatures } from "../units/feature-batches.ts";
import type { UnitBatches } from "../units/unit-batches.ts";
import type { UnitMirror } from "../units/unit-mirror.ts";
import type { TeamView } from "../units/unit-visibility.ts";

export type Point = [number, number, number];

/** The units of the latest simulation frame read, by index (0 .. count) or by id. */
export class UnitsView {
  private readonly mirror: UnitMirror;
  private readonly clock: PlaybackClock;

  constructor(mirror: UnitMirror, clock: PlaybackClock) {
    this.mirror = mirror;
    this.clock = clock;
  }

  /** The simulation frame the units are of (-1 before the first). */
  get frame(): number {
    return this.mirror.frame;
  }

  get count(): number {
    return this.mirror.count;
  }

  /** The id of the index-th live unit. */
  id(index: number): number {
    return this.mirror.ids[index] as number;
  }

  /** The live units' ids (a copy). */
  ids(): number[] {
    return Array.from(this.mirror.ids.subarray(0, this.mirror.count));
  }

  /** The index of unit `id` among the live units, -1 if it is not one. */
  indexOf(id: number): number {
    return this.mirror.ids.subarray(0, this.mirror.count).indexOf(id);
  }

  alive(id: number): boolean {
    return this.mirror.alive(id);
  }

  def(id: number): number {
    return this.mirror.def[id] as number;
  }

  team(id: number): number {
    return this.mirror.team[id] as number;
  }

  /** Health over maximum health, 0..1. */
  health(id: number): number {
    return this.mirror.health[id] as number;
  }

  /** Build progress, 0..1 (1 once built). */
  built(id: number): number {
    return this.mirror.built[id] as number;
  }

  /** The record's flags (layout.ts Flags). */
  flags(id: number): number {
    return this.mirror.flags[id] as number;
  }

  /** Where unit `id` is in the latest frame. */
  position(id: number): Point {
    return pointAt(this.mirror.current, id * 4);
  }

  /** Whether unit `id` moved across the ground (x or z) between the last two frames. */
  moved(id: number): boolean {
    const { previous, current } = this.mirror;
    const at = id * 4;
    return previous[at] !== current[at] || previous[at + 2] !== current[at + 2];
  }

  /** The direction unit `id`'s up points in, in the latest frame. */
  up(id: number): Point {
    const up = upOf(this.mirror.currentTurn, id * 4, new Float32Array(3));
    return [up[0] as number, up[1] as number, up[2] as number];
  }

  /** How far drawing at time `now` is from the previous towards the latest frame (0..1). */
  alpha(now: number): number {
    return this.clock.alpha(now);
  }

  /** The simulation time drawn at `alpha`, in frames. */
  drawnFrame(alpha: number): number {
    const { from, to } = this.clock;
    return from + (to - from) * alpha;
  }

  /** Writes x, y, z and the orientation of unit `id` at `alpha` into out[at .. at + 7]. */
  interpolate(id: number, alpha: number, out: Float32Array, at: number): void {
    this.mirror.interpolate(id, alpha, out, at);
  }
}

/** The shown ally team's sight: its grid, how each unit is seen, radar errors. */
export class SightView {
  private readonly view: ViewCopy;
  private readonly teamView: TeamView;

  constructor(view: ViewCopy, teamView: TeamView) {
    this.view = view;
    this.teamView = teamView;
  }

  /** The ally team whose sight is shown, -1: the full view. */
  get allyTeam(): number {
    return this.view.allyTeam;
  }

  /** Whether a view is shown and its unit flags are for it. */
  get active(): boolean {
    return this.view.active;
  }

  /** Whether the grid is the shown view's. */
  get gridActive(): boolean {
    return this.view.gridActive;
  }

  get gridWidth(): number {
    return this.view.gridWidth;
  }

  get gridHeight(): number {
    return this.view.gridHeight;
  }

  /** Grid copies taken so far: changes when a new grid arrived. */
  get gridCopies(): number {
    return this.view.gridCopies;
  }

  /** Cell i of the grid (rows along z; layout.ts GridBits). */
  cell(i: number): number {
    return this.view.grid[i] as number;
  }

  /** How unit `id` of `team` is seen (unit-visibility.ts Seen). */
  seen(id: number, team: number): number {
    return this.teamView.modeOf(id, team);
  }

  /** The radar error of unit `id` into out[at .. at + 3); false if it has none now. */
  radarError(id: number, out: Float32Array, at: number): boolean {
    return this.view.radarError(id, out, at);
  }
}

/** The live features of the feature table as last read. */
export class FeaturesView {
  private readonly live: LiveFeatures;
  private readonly copy: FeatureCopy;

  constructor(live: LiveFeatures, copy: FeatureCopy) {
    this.live = live;
    this.copy = copy;
  }

  get count(): number {
    return this.live.count;
  }

  /** The id of the index-th live feature. */
  id(index: number): number {
    return this.live.ids[index] as number;
  }

  def(id: number): number {
    return this.copy.def(id);
  }

  team(id: number): number {
    return this.copy.team(id);
  }

  position(id: number): Point {
    return pointAt(this.copy.floats, id * FEATURE_RECORD_WORDS + FeatureWord.position);
  }

  /** Reads of the feature table so far that walked all of it. */
  get scans(): number {
    return this.copy.scans;
  }
}

/** What the last frame drew. */
export interface Drawn {
  models: number; // unit model instances
  others: number; // boxes and markers
  icons: number;
  bars: number;
  culled: number;
  definitions: number; // unit definitions drawn as models
  featureModels: number;
  featureShapes: number;
  terrainTiles: number;
  terrainCells: number; // two triangles each
}

export function drawnBy(units: UnitBatches, features: FeatureBatches, terrain: TerrainLod): Drawn {
  return {
    models: units.modelCount,
    others: units.otherCount,
    icons: units.iconCount,
    bars: units.barCount,
    culled: units.culled,
    definitions: units.rangeCount,
    featureModels: features.modelCount,
    featureShapes: features.otherCount,
    terrainTiles: terrain.count,
    terrainCells: terrain.cells,
  };
}

function pointAt(values: Float32Array, at: number): Point {
  return [values[at] as number, values[at + 1] as number, values[at + 2] as number];
}
