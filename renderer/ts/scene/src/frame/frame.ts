// What to draw: one frame as plain data, written by the frame builder
// (frame-builder.ts) and drawn by a backend (backend.ts). Its arrays
// grow with the game (growth.ts) and are rewritten each frame; the instance layouts are the
// renderer's own (see the README), not the render interface's. A backend
// uploads what changed (versions and counters say what) and draws it.

import type { CloudInstances } from "../effects/clouds.ts";
import { Craters } from "../effects/craters.ts";
import type { ProjectileModels } from "../effects/projectile-models.ts";
import type { EffectInstances, ProjectileInstances } from "../effects/shot-instances.ts";
import type { TrailInstances } from "../effects/smoke-trails.ts";
import type { FogBlend } from "../fog/fog-blend.ts";
import type { PaletteStore } from "../models/palette-store.ts";
import { BLOB_FLOATS, Discs, RING_FLOATS } from "../overlays/discs.ts";
import { Ghosts } from "../overlays/ghosts.ts";
import type { Minimap } from "../overlays/minimap.ts";
import { MinimapShapes } from "../overlays/minimap-shapes.ts";
import { OrderLines } from "../overlays/order-lines.ts";
import { RangeRings } from "../overlays/range-rings.ts";
import type { ViewCopy } from "../reader/view-copy.ts";
import type { TerrainCopy } from "../terrain/terrain-copy.ts";
import type { TerrainLod } from "../terrain/terrain-lod.ts";
import type { BuildStreams } from "../units/build-streams.ts";
import type { FeatureBatches } from "../units/feature-batches.ts";
import type { UnitBatches } from "../units/unit-batches.ts";
import type { FrameUniforms, Heightmap } from "./frame-uniforms.ts";
import { SKY } from "./palette.ts";
import type { DrawTables } from "./tables.ts";

/** A colour, 0..1 per channel. */
export interface Colour {
  r: number;
  g: number;
  b: number;
  a: number;
}

export const SKY_COLOUR: Colour = { r: SKY[0], g: SKY[1], b: SKY[2], a: 1 };

/** The parts of a frame that the builder owns and rewrites. */
export interface FrameParts {
  heightmap: Heightmap;
  terrain: TerrainCopy;
  terrainLod: TerrainLod;
  uniforms: FrameUniforms;
  units: UnitBatches;
  features: FeatureBatches;
  projectileModels: ProjectileModels;
  streams: BuildStreams;
  projectiles: ProjectileInstances;
  effects: EffectInstances;
  trails: TrailInstances;
  clouds: CloudInstances;
  view: ViewCopy;
  fog: FogBlend;
  minimap: Minimap;
  palette: PaletteStore;
  tables: DrawTables;
}

export class Frame {
  /** The heightmap: the heights as they are now (its array is `terrain.heights`). */
  readonly heightmap: Heightmap;
  /** What changed in the heightmap: each backend uploads the changes after the revision it has. */
  readonly terrain: TerrainCopy;
  /** The terrain's tiles drawn, by level (terrain-lod.ts). */
  readonly terrainLod: TerrainLod;
  /** The frame uniforms (webgpu's shaders/include/frame.wgsl `struct Frame`). */
  readonly uniforms: FrameUniforms;
  /** The colour the picture is cleared to. */
  clear: Colour = SKY_COLOUR;
  /** Whether the map beyond its edges is drawn (map-surroundings.ts: not on a void-water map). */
  mapEdge = true;
  /** The simulation time drawn, in frames (fractional), whether shots are drawn or not. */
  drawnFrame = 0;
  /** Units: models by definition (ranges), boxes and markers, health bars, icons. */
  readonly units: UnitBatches;
  /** Features: models by definition, shapes. */
  readonly features: FeatureBatches;
  /** Projectiles drawn as their weapon's model: instances by model, rebuilt every frame. */
  readonly projectileModels: ProjectileModels;
  /** Changes whenever the feature instances were rebuilt. */
  featureBuilds = 0;
  /** Blob shadows (BLOB_FLOATS each). */
  readonly blobs: Discs;
  /** Selection rings (RING_FLOATS each). */
  readonly rings: Discs;
  /** Range rings (RANGE_RING_FLOATS each). */
  readonly ranges = new RangeRings();
  /** Buildings being placed, as their translucent model (ghosts.ts). */
  readonly ghosts = new Ghosts();
  /** The shapes on the minimap (SHAPE_FLOATS each). */
  readonly shapes = new MinimapShapes();
  /** Nano streams. */
  readonly streams: BuildStreams;
  /** The selected units' orders as line segments. */
  readonly orders = new OrderLines();
  /** Projectiles by slot, and the events of the latest read. */
  readonly projectiles: ProjectileInstances;
  readonly effects: EffectInstances;
  /** Smoke trails and bubbles: a ring of pieces laid as time passes. */
  readonly trails: TrailInstances;
  /** Large explosions and launch clouds: the particles alive at the time drawn. */
  readonly clouds: CloudInstances;
  /** Scorch marks on the ground (drawn when `showCraters`). */
  readonly craters: Craters;
  showCraters = true;
  /** The view: its grid (uploaded when gridCopies changes). */
  readonly view: ViewCopy;
  /** The fog's blend between grids (a new grid is folded when folds changes). */
  readonly fog: FogBlend;
  /** The minimap, when the page shows one. */
  readonly minimap: Minimap;
  /** The piece transforms (uploaded by their changed pages). */
  readonly palette: PaletteStore;
  /** Unit sizes, team colours, feature shapes, weapons. */
  readonly tables: DrawTables;

  constructor(parts: FrameParts) {
    this.heightmap = parts.heightmap;
    this.terrain = parts.terrain;
    this.terrainLod = parts.terrainLod;
    this.uniforms = parts.uniforms;
    this.units = parts.units;
    this.features = parts.features;
    this.projectileModels = parts.projectileModels;
    this.streams = parts.streams;
    this.projectiles = parts.projectiles;
    this.effects = parts.effects;
    this.trails = parts.trails;
    this.clouds = parts.clouds;
    this.craters = new Craters(parts.heightmap);
    this.view = parts.view;
    this.fog = parts.fog;
    this.minimap = parts.minimap;
    this.palette = parts.palette;
    this.tables = parts.tables;
    this.blobs = new Discs(BLOB_FLOATS);
    this.rings = new Discs(RING_FLOATS);
  }
}
