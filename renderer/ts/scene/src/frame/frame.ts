// What to draw: one frame as plain data, written by the frame builder
// (frame-builder.ts) and drawn by a backend (backend.ts). Its arrays
// grow with the game (growth.ts) and are rewritten each frame; the instance layouts are the
// renderer's own (see the README), not the render interface's. A backend
// uploads what changed (versions and counters say what) and draws it.

import { BeamInstances } from "../effects/beams.ts";
import type { CloudInstances } from "../effects/clouds.ts";
import { Craters } from "../effects/craters.ts";
import type { Fires } from "../effects/fires.ts";
import { Jets } from "../effects/jets.ts";
import type { LightInstances } from "../effects/lights.ts";
import { Orbs } from "../effects/orbs.ts";
import type { ProjectileModels } from "../effects/projectile-models.ts";
import type { ShardInstances } from "../effects/shards.ts";
import type { EffectInstances, ProjectileInstances } from "../effects/shot-instances.ts";
import type { TrailInstances } from "../effects/smoke-trails.ts";
import type { Snow } from "../effects/snow.ts";
import { SparkInstances } from "../effects/sparks.ts";
import type { Tracks } from "../effects/tracks.ts";
import { WaterParticles } from "../effects/water-particles.ts";
import { WreckBeams } from "../effects/wreck-beams.ts";
import type { FogBlend } from "../fog/fog-blend.ts";
import type { PaletteStore } from "../models/palette-store.ts";
import { Discs, RING_FLOATS } from "../overlays/discs.ts";
import { Ghosts } from "../overlays/ghosts.ts";
import { GroundPlates } from "../overlays/ground-plates.ts";
import type { Minimap } from "../overlays/minimap.ts";
import { MinimapShapes } from "../overlays/minimap-shapes.ts";
import { OrderLines } from "../overlays/order-lines.ts";
import { RangeRings } from "../overlays/range-rings.ts";
import { SHADOW_SHAPE_FLOATS } from "../overlays/shadow-shapes.ts";
import { UnitContacts } from "../overlays/unit-contacts.ts";
import { UnitMarks } from "../overlays/unit-marks.ts";
import { WreckPlates } from "../overlays/wreck-plates.ts";
import type { ViewCopy } from "../reader/view-copy.ts";
import type { EdgeView } from "../terrain/edge-view.ts";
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
  edgeView: EdgeView;
  uniforms: FrameUniforms;
  units: UnitBatches;
  features: FeatureBatches;
  projectileModels: ProjectileModels;
  streams: BuildStreams;
  projectiles: ProjectileInstances;
  effects: EffectInstances;
  trails: TrailInstances;
  clouds: CloudInstances;
  fires: Fires;
  lights: LightInstances;
  snow: Snow;
  shards: ShardInstances;
  view: ViewCopy;
  fog: FogBlend;
  minimap: Minimap;
  palette: PaletteStore;
  tables: DrawTables;
  tracks: Tracks;
}

export class Frame {
  /** The heightmap: the heights as they are now (its array is `terrain.heights`). */
  readonly heightmap: Heightmap;
  /** What changed in the heightmap: each backend uploads the changes after the revision it has. */
  readonly terrain: TerrainCopy;
  /** The terrain's tiles drawn, by level (terrain-lod.ts). */
  readonly terrainLod: TerrainLod;
  /** The parts in view of the map beyond its edges (edge-view.ts). */
  readonly edgeView: EdgeView;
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
  /** Shadow shapes (SHADOW_SHAPE_FLOATS each), where no shadow map is drawn. */
  readonly shadowShapes: Discs;
  /** The dark ground around buildings, once its atlas is in. */
  readonly groundPlates = new GroundPlates();
  /** The dark ground under wrecks and rocks (rebuilt with the features). */
  readonly wreckPlates = new WreckPlates();
  /** The dirty soil at the walls of buildings (Look.contact). */
  readonly unitContacts = new UnitContacts();
  /** The marks units leave on the ground (Look.tracks). */
  readonly tracks: Tracks;
  /** The jet flames of aircraft. */
  readonly jets = new Jets();
  /** The glowing orbs in reactors, junos and shield generators. */
  readonly orbs = new Orbs();
  /** The foam and spray of splashes at the water's surface. */
  readonly water = new WaterParticles();
  /** Snow, on a snow map. */
  readonly snow: Snow;
  /** The small pictures over units: idle, waiting, repeating, holding fire, self-destructing. */
  readonly marks = new UnitMarks();
  /** The side of the shadow map to draw, in texels (0: none). */
  shadowMapSize = 0;
  /** Whether the shadows' edges are soft with distance, which reads the shadow map's depths in ranges. */
  softShadows = false;
  /** Whether hills throw shadows (ground-shade.ts). */
  groundShaded = false;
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
  /** Laser beams: the ones that show at the time drawn. */
  readonly beams = new BeamInstances();
  /** The sparks where beams hit and the lightning of EMP weapons. */
  readonly sparks = new SparkInstances();
  /** The pieces of metal that explosions throw. */
  readonly shards: ShardInstances;
  /** The columns of light on commanders' wrecks. */
  readonly wreckBeams = new WreckBeams();
  /** Large explosions and launch clouds: the particles alive at the time drawn. */
  readonly clouds: CloudInstances;
  /** The fire and smoke of burning trees and fresh wrecks: rings of particles laid as time passes. */
  readonly fires: Fires;
  /** The lights of shots, beams and explosions over the ground in view. */
  readonly lights: LightInstances;
  /** The side of the light map to draw them into, in texels (0: none). */
  lightMapSize = 0;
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
    this.edgeView = parts.edgeView;
    this.uniforms = parts.uniforms;
    this.units = parts.units;
    this.features = parts.features;
    this.projectileModels = parts.projectileModels;
    this.streams = parts.streams;
    this.projectiles = parts.projectiles;
    this.effects = parts.effects;
    this.trails = parts.trails;
    this.clouds = parts.clouds;
    this.fires = parts.fires;
    this.lights = parts.lights;
    this.snow = parts.snow;
    this.shards = parts.shards;
    this.craters = new Craters(parts.heightmap);
    this.view = parts.view;
    this.fog = parts.fog;
    this.minimap = parts.minimap;
    this.palette = parts.palette;
    this.tables = parts.tables;
    this.shadowShapes = new Discs(SHADOW_SHAPE_FLOATS);
    this.tracks = parts.tracks;
    this.rings = new Discs(RING_FLOATS);
  }
}
