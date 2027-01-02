// The frame builder: from the interface reader's state to what to draw this
// frame (frame.ts), with no GPU in it. Per animation frame it reads the
// tables again if they changed, the latest simulation frame if there is a new
// one (units, pieces, shots, features, builders), the playback state and the
// view; then it places the camera and builds the frame at the time the
// playback clock gives (from the source's speed, pause and seek
// epoch; a new epoch resets, in `restart`, what carries over between frames):
// uniforms, culled and sorted unit instances, health bars, icons, shadow
// shapes, selection rings, nano streams and (when they or the camera
// changed) the features. A backend uploads and draws the result.

import type { OrbitCamera } from "../camera/orbit-camera.ts";
import { ReadProfile } from "../diagnostics/read-profile.ts";
import { CloudInstances } from "../effects/clouds.ts";
import { DebrisTrails } from "../effects/debris-trails.ts";
import { FelledTrees } from "../effects/felled-trees.ts";
import { Fires } from "../effects/fires.ts";
import { hidesAt } from "../effects/hiding.ts";
import type { JetTable, JetUnits } from "../effects/jets.ts";
import { LightInstances } from "../effects/lights.ts";
import type { OrbTable, OrbUnits } from "../effects/orbs.ts";
import { PastWakes, type UnitsAt } from "../effects/past-wakes.ts";
import { ProjectileModels } from "../effects/projectile-models.ts";
import { addReclaimShards } from "../effects/reclaim-shards.ts";
import { ShardInstances } from "../effects/shards.ts";
import {
  EFFECT_CAPACITY,
  EffectInstances,
  ProjectileInstances,
  type ShotStats,
} from "../effects/shot-instances.ts";
import { type ShownSight, SightWatch } from "../effects/sight-watch.ts";
import { TRAIL_CAPACITY, TrailInstances } from "../effects/smoke-trails.ts";
import { Snow } from "../effects/snow.ts";
import { Splashes } from "../effects/splashes.ts";
import { Tracks } from "../effects/tracks.ts";
import { TreeFires } from "../effects/tree-fires.ts";
import { pieceSpots, Wakes, type WakeTable } from "../effects/wakes.ts";
import type { WeaponTable } from "../effects/weapon-effects.ts";
import { WreckFires } from "../effects/wreck-fires.ts";
import { FogBlend } from "../fog/fog-blend.ts";
import { clipW, project } from "../math/mat4.ts";
import type { Bounds, ModelMesh } from "../models/model-mesh.ts";
import { PaletteStore } from "../models/palette-store.ts";
import { DEFAULT_SELECTION_ALPHA } from "../overlays/discs.ts";
import type { QueuedBuilds } from "../overlays/ghosts.ts";
import { Minimap, type MinimapUnits } from "../overlays/minimap.ts";
import { MAX_ORDER_UNITS, OrderBook } from "../overlays/order-book.ts";
import type { QueueSource } from "../overlays/order-lines.ts";
import { FrameOrderWorld } from "../overlays/order-world.ts";
import { Selection } from "../overlays/selection.ts";
import { writeShadowShapes } from "../overlays/shadow-shapes.ts";
import type { MarkUnits, MarkView } from "../overlays/unit-marks.ts";
import type { WreckTable } from "../overlays/wreck-plates.ts";
import { DetailsRequest } from "../reader/details-request.ts";
import { FeatureCopy } from "../reader/feature-copies.ts";
import {
  BuilderCopy,
  FrameCopy,
  type InterfaceReader,
  newPlaybackState,
  type PlaybackState,
} from "../reader/interface-reader.ts";
import { FEATURE_RECORD_WORDS, FeatureWord, GridBits, NO_ALLY_TEAM } from "../reader/layout.ts";
import type {
  FeatureDefInfo,
  GroundRecord,
  IconTypeInfo,
  MapInfoRecord,
  TeamInfo,
  UnitDefInfo,
  WeaponDefInfo,
} from "../reader/records.ts";
import { EventCopy, ProjectileCopy } from "../reader/shot-copies.ts";
import { type TableWatches, tableWatches } from "../reader/table-watch.ts";
import { ViewCopy } from "../reader/view-copy.ts";
import { EdgeView } from "../terrain/edge-view.ts";
import { heightAt } from "../terrain/heights.ts";
import { LevelledGround } from "../terrain/levelled-ground.ts";
import { surroundings } from "../terrain/map-surroundings.ts";
import { bc1Brightness, luma, mapTone } from "../terrain/map-tone.ts";
import type { TerrainCopy, TerrainRect } from "../terrain/terrain-copy.ts";
import { TerrainLod } from "../terrain/terrain-lod.ts";
import { TerrainTiles } from "../terrain/terrain-tiles.ts";
import type { TextureData } from "../terrain/texture-data.ts";
import { UnseenTerrain } from "../terrain/unseen-terrain.ts";
import { type MapTerms, type WaterLook, waterLook } from "../terrain/water-look.ts";
import { BuildStreams, type StreamUnits } from "../units/build-streams.ts";
import { Casters } from "../units/casters.ts";
import { FeatureBatches, LiveFeatures } from "../units/feature-batches.ts";
import { IconAtlas } from "../units/icon-atlas.ts";
import { DEFAULT_ICON_RULE, type IconRule, iconSide, iconsOff } from "../units/icon-rule.ts";
import { streamUnits } from "../units/stream-units.ts";
import { UnitBars } from "../units/unit-bars.ts";
import { DefShapes, type LodView, UnitBatches } from "../units/unit-batches.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { UnitPoses } from "../units/unit-poses.ts";
import { UnitStates } from "../units/unit-states.ts";
import { NO_UNITS, Seen, TeamView, type Visibility } from "../units/unit-visibility.ts";
import { wearRule } from "../units/unit-wear.ts";
import { WreckBars, type WreckSource } from "../units/wreck-bars.ts";
import {
  DEFAULT_PRESET,
  Look,
  preset,
  type Quality,
  type ShadowKind,
  VARIETY_LOOKS,
} from "../viewer/quality.ts";
import { oneColourPerAllyTeam } from "./ally-colours.ts";
import { Frame } from "./frame.ts";
import { FrameUniforms, type Heightmap, U } from "./frame-uniforms.ts";
import { MIN_SLOTS } from "./growth.ts";
import { LightView } from "./light-view.ts";
import { frameEpoch, PlaybackClock } from "./playback-clock.ts";
import { ShadowView } from "./shadow-view.ts";
import { DrawTables } from "./tables.ts";

// The haze starts this many camera distances (to the point looked at)
// away, reaches its most HAZE_RANGE distances further, and takes that much of the colour.
const HAZE_START = 1.3;
const HAZE_RANGE = 3;
const HAZE_MOST = 0.6;
const MARKER_CSS_PIXELS = 6; // a unit's box smaller than this is drawn as a marker this size
const NO_FEATURES = new LiveFeatures(0);

/** What the frame is drawn into: its size in pixels and pixels per CSS pixel. */
export interface ViewSize {
  width: number;
  height: number;
  pixelRatio: number;
  /** The screen's long side in CSS pixels (0: not known), for the icons' size (icon-rule.ts). */
  screenSide?: number;
}

/** Told about reads that may need assets (asset-loading.ts). */
export interface FrameListener {
  /** A new simulation frame was read (its units are in the mirror). */
  frameRead(): void;
  /** Feature ids[0 .. count) changed or appeared in the latest read. */
  featuresChanged(ids: Uint32Array, count: number): void;
  /** The feature definitions were read (again). */
  featureDefsRead(): void;
}

const NO_COLOUR = [1, 1, 1]; // of a team that is not known

/** The look with better shadows (looks.wgsl): a finer shadow map, and a shade around each unit. */
const LOOK_SHADOWS = 128;
const FINE_SHADOW_MAP = 4096;
/** The engine's SMF_INTENSITY_MULT. */
const GROUND_INTENSITY = 0.82;

export class FrameBuilder {
  readonly frame: Frame;
  readonly uniforms: FrameUniforms;
  readonly readProfile = new ReadProfile(); // reading new simulation frames, by phase
  readonly map: MapInfoRecord;
  /** The map's own water terms from the block, if it has them. */
  private readonly ownWater: MapTerms | null;
  readonly heightmap: Heightmap;
  /** The heights as they are now (the terrain log's changes copied in), numbered by change. */
  readonly terrain: TerrainCopy;
  /** The terrain's tiles: their bounds and errors, kept current with the heights. */
  private readonly terrainTiles: TerrainTiles;
  private readonly unseenTerrain: UnseenTerrain;
  private readonly levelledGround: LevelledGround;
  /** The tiles drawn and their levels, chosen for each frame's camera. */
  private readonly terrainLod: TerrainLod;
  private readonly edgeView: EdgeView;
  readonly playback: PlaybackState = newPlaybackState();
  /** The time drawn, from the source's playback status. */
  readonly clock = new PlaybackClock();
  /** The seek epoch of the latest frame read (-1: none yet), and how many began. */
  epoch = -1;
  restarts = 0;
  unitDefs: UnitDefInfo[] = [];
  teams: TeamInfo[] = [];
  private readTeams: TeamInfo[] = []; // as the source tells them (teams: as drawn)
  private allyColours = false; // one colour per ally team (setOneColourPerAllyTeam)
  weaponDefs: WeaponDefInfo[] = [];
  private weaponTable: WeaponTable = {};
  featureDefs: FeatureDefInfo[] = [];
  readonly mirror: UnitMirror;
  readonly poses: UnitPoses;
  readonly units: UnitBatches;
  readonly shapes: DefShapes;
  /** The units that are paralysed or cloaked, by their records and as the page reports them. */
  readonly unitStates = new UnitStates();
  /** The bars of shields, reloads, stockpiles and captures, as the page reports them. */
  readonly unitBars = new UnitBars();
  /** The bars of wrecks reclaimed and resurrected, as the page reports them. */
  readonly wreckBars = new WreckBars();
  readonly projectiles: ProjectileCopy; // the projectile table as last read
  readonly events: EventCopy; // the events of the latest read
  readonly shotStats: ShotStats = {
    slotsDrawn: 0,
    live: 0,
    eventsLastFrame: 0,
    eventsMax: 0,
    liveMax: 0,
    eventsLost: 0,
  };
  readonly features: FeatureCopy; // the feature table as last read
  readonly liveFeatures: LiveFeatures;
  readonly featureBatches: FeatureBatches;
  readonly featureShapes: DefShapes; // by feature definition id
  readonly projectileModels: ProjectileModels; // projectiles drawn as their weapon's model
  readonly icons = new IconAtlas();
  readonly builders: BuilderCopy; // the builders at work, as last read
  readonly view: ViewCopy; // one ally team's view, as last read
  readonly teamView: TeamView;
  readonly fog = new FogBlend();
  /** Whether the ground and the minimap are tinted by what is sighted and what radar covers. */
  coverageView = false;
  readonly minimap: Minimap;
  readonly selection: Selection;
  readonly details: DetailsRequest;
  /** The selected units' queues and rally orders, from the orders answers. */
  readonly orders: OrderBook;
  /** Off: no orders are drawn (the details are still asked for). */
  showOrders = true;
  private readonly orderWorld: FrameOrderWorld;
  readonly lod: LodView;
  listener: FrameListener | null = null;
  /** Told the events of every read and their epoch (the page's sound plays from them). */
  onEvents: ((events: EventCopy, epoch: number) => void) | null = null;
  showShots = true;
  showBuilds = true;
  /** Off: no units are drawn (the ground and features alone). */
  showUnits = true;
  private levelErrorPixels = 0; // CSS pixels a level of detail may be off by (0: none is drawn)
  markerPixels = MARKER_CSS_PIXELS;
  /** The icon rule's numbers (the lod's view holds this object). */
  readonly iconRule: IconRule = { ...DEFAULT_ICON_RULE };
  /** The bars' scale, and their height factor (1: BAR's default). */
  barScale = 1;
  barHeight = 1;
  /** The selection rings' opacity, and the factor of how much the fog darkens (1: the defaults). */
  selectionAlpha = DEFAULT_SELECTION_ALPHA;
  fogStrength = 1;
  simFramesSeen = 0;
  private featuresShown = true;
  private betterShadows = false;
  private contacts = false; // Look.contact
  private shadows: ShadowKind = preset(DEFAULT_PRESET).shadows;
  private shadowMapSize = preset(DEFAULT_PRESET).shadowMapSize;
  private readonly shadowView = new ShadowView();
  private lightMapSize = preset(DEFAULT_PRESET).lightMapSize;
  private readonly lightView = new LightView();
  private readonly casters: Casters;
  private readonly featureAsShape: Uint8Array; // drawn as a shape when it has no model
  private readonly lastViewProjection = new Float32Array(16);
  private iconTypes: IconTypeInfo[] = [];
  private readonly reader: InterfaceReader;
  private readonly copy: FrameCopy;
  private readonly tables: TableWatches;
  private readonly streams: BuildStreams;
  private readonly streamUnits: StreamUnits;
  private readonly minimapUnits: MinimapUnits;
  private groundLight: Pick<GroundRecord, "ambient" | "diffuse"> = {
    ambient: [0.5, 0.5, 0.5],
    diffuse: [0.5, 0.5, 0.5],
  };
  private readonly jetUnits: JetUnits;
  private readonly orbUnits: OrbUnits;
  private readonly splashes: Splashes;
  private readonly wakes: Wakes;
  private readonly pastWakes: PastWakes;
  private readonly cloaked = (id: number) => this.unitStates.cloakOf(id) !== 0;
  private readonly markUnits: MarkUnits;
  private readonly markView: MarkView;

  // slots: the units, features and projectiles the arrays have room for to
  // begin with (they grow with the game).
  constructor(reader: InterfaceReader, slots = MIN_SLOTS) {
    this.reader = reader;
    const grid = reader.viewGrid();
    this.view = new ViewCopy(slots, grid.width, grid.height, grid.cellSize);
    this.teamView = new TeamView(this.view);
    this.terrain = reader.terrainCopy();
    this.unseenTerrain = new UnseenTerrain(
      reader.heightmapWidth,
      reader.heightmapHeight,
      reader.squareSize,
    );
    this.heightmap = {
      heights: this.terrain.heights,
      width: reader.heightmapWidth,
      height: reader.heightmapHeight,
      squareSize: reader.squareSize,
    };
    this.levelledGround = new LevelledGround(this.terrain, this.heightmap);
    this.debrisTrails = new DebrisTrails(this.heightmap);
    this.uniforms = new FrameUniforms(this.heightmap);
    this.casters = new Casters(this.heightmap);
    this.terrainTiles = new TerrainTiles(this.heightmap, this.terrain.revision);
    this.terrainLod = new TerrainLod(this.terrainTiles, reader.squareSize);
    this.edgeView = new EdgeView(this.terrainTiles, this.heightmap);
    this.map = reader.mapInfo();
    this.ownWater = reader.water();
    this.setWaterLook(null);
    const around = surroundings(this.map);
    this.uniforms.setSurroundings(around);
    this.uniforms.setLighting(reader.lighting());
    const ground = reader.ground();
    if (ground) {
      this.uniforms.setGroundSun(ground.diffuse);
      this.groundLight = ground;
    }
    this.projectiles = new ProjectileCopy(slots);
    this.events = new EventCopy(EFFECT_CAPACITY);
    this.features = new FeatureCopy(slots);
    this.liveFeatures = new LiveFeatures(slots);
    const featureDefCount = Math.max(1, reader.featureDefCount);
    const defCount = Math.max(1, reader.unitDefCount);
    this.featureBatches = new FeatureBatches(slots, featureDefCount, defCount);
    this.projectileModels = new ProjectileModels(slots, defCount + featureDefCount);
    this.featureShapes = new DefShapes(featureDefCount);
    this.featureAsShape = new Uint8Array(featureDefCount);
    this.copy = new FrameCopy(slots);
    this.mirror = new UnitMirror(slots);
    const palette = new PaletteStore();
    this.poses = new UnitPoses(reader, palette, slots);
    this.units = new UnitBatches(slots, defCount);
    this.shapes = new DefShapes(defCount);
    this.builders = new BuilderCopy(slots);
    this.selection = new Selection(slots);
    this.units.selected = (id) => this.selection.has(id);
    this.units.states = this.unitStates;
    this.units.reported = this.unitBars;
    this.details = new DetailsRequest(reader);
    this.orders = new OrderBook(reader, reader.maxUnits);
    this.orderWorld = new FrameOrderWorld(
      this.mirror,
      this.teamView,
      this.shapes,
      this.featurePlace,
    );
    this.streams = new BuildStreams(slots);
    this.lod = {
      viewProjection: this.uniforms.viewProjection,
      pixelsPerUnit: 1,
      markerPixels: 1,
      viewWidth: 1,
      viewHeight: 1,
      iconSide: 1,
      groundDistance: 0,
      icons: this.iconRule,
      casters: this.casters,
    };
    this.markView = { viewProjection: this.lod.viewProjection, pixelsPerUnit: 1, pixelRatio: 1 };
    this.tables = tableWatches(reader);
    const s = reader.squareSize;
    this.minimap = new Minimap(
      slots,
      (reader.heightmapWidth - 1) * s,
      (reader.heightmapHeight - 1) * s,
    );
    this.frame = new Frame({
      snow: new Snow(this.map.name),
      heightmap: this.heightmap,
      terrain: this.terrain,
      terrainLod: this.terrainLod,
      edgeView: this.edgeView,
      uniforms: this.uniforms,
      units: this.units,
      features: this.featureBatches,
      projectileModels: this.projectileModels,
      streams: this.streams,
      projectiles: new ProjectileInstances(slots),
      effects: new EffectInstances(EFFECT_CAPACITY),
      trails: new TrailInstances(TRAIL_CAPACITY, slots),
      clouds: new CloudInstances(this.heightmap, slots),
      fires: new Fires([this.treeFires, this.wreckFires, this.debrisTrails]),
      lights: new LightInstances(this.heightmap, this.lightView),
      shards: new ShardInstances(),
      view: this.view,
      fog: this.fog,
      minimap: this.minimap,
      palette,
      tables: new DrawTables(),
      tracks: new Tracks(this.shapes, this.heightmap, this.map.hasWater),
    });
    this.frame.effects.blasts = this.frame.clouds;
    this.splashes = new Splashes(this.heightmap, EFFECT_CAPACITY);
    this.frame.effects.splashes = this.splashes;
    this.wakes = new Wakes(this.heightmap, this.map.hasWater);
    this.pastWakes = new PastWakes(this.wakes, this.frame.tracks);
    this.frame.ghosts.follow(this.queuedBuilds);
    this.frame.mapEdge = around.extension;
    this.streamUnits = streamUnits({
      mirror: this.mirror,
      poses: this.poses,
      shapes: this.shapes,
      palette,
      shown: (id) => this.showUnits && this.isSeen(id),
    });
    this.jetUnits = {
      mirror: this.mirror,
      poses: this.poses,
      palette,
      shown: (id) => this.units.has(id) && this.isSeen(id) && this.unitStates.cloakOf(id) === 0,
    };
    this.orbUnits = {
      mirror: this.mirror,
      poses: this.poses,
      palette,
      shown: this.jetUnits.shown,
      colourOf: this.colourOf,
    };
    this.markUnits = {
      mirror: this.mirror,
      shapes: this.shapes,
      shown: (id) => this.units.has(id) && this.isSeen(id),
      cellOf: (picture) => this.icons.cellOf(picture),
    };
    this.minimapUnits = {
      mirror: this.mirror,
      alpha: 1,
      visibility: this.teamView,
      shapes: this.shapes,
      sizes: this.frame.tables.unitSizes.data,
      selected: (id) => this.selection.has(id),
    };
  }

  /**
   * The water's look: the map's surface colour, its other terms if
   * given (water-look.ts), else the block's water record's.
   */
  setWaterLook(own: Partial<WaterLook> | null): void {
    const terms = own ?? this.ownWater;
    this.uniforms.setWater(this.map.hasWater, waterLook(this.map.waterSurfaceColour, terms));
  }

  /**
   * The map's tone (Quality.look's experiment), from its minimap: the land's mean colour, lit
   * by the ground's ambient light and the sun on flat ground.
   */
  setMapTone({ format, levels }: TextureData): void {
    const level = levels.find(({ width }) => width === 64);
    if (!level || !format.startsWith("bc1")) return;
    const { heightmap, uniforms } = this;
    const side = [heightmap.width, heightmap.height].map((n) => (n - 1) * heightmap.squareSize);
    const land = (u: number, v: number) =>
      heightAt(heightmap, u * (side[0] as number), v * (side[1] as number)) > 0;
    const { ambient, diffuse } = this.groundLight;
    const light = luma(...ambient) + luma(...diffuse) * (uniforms.data[U.sun + 1] as number);
    const { mean, spread, warm } = bc1Brightness(level.data, 16, land);
    if (mean > 0)
      uniforms.setMapTone(mapTone(mean * light * GROUND_INTENSITY, spread / mean, warm));
  }

  /** The quality settings' parts that are frame data: shader effects, shadows, trails. */
  setQuality(quality: Quality): void {
    this.uniforms.setQuality(quality);
    this.units.measured = ((quality.look ?? 0) & Look.dust) !== 0;
    this.units.numbered = ((quality.look ?? 0) & VARIETY_LOOKS) !== 0;
    this.terrainLod.budget = quality.terrainCells;
    this.projectileModels.minPixels = quality.projectileModelPixels;
    this.levelErrorPixels = quality.levelErrorPixels ?? 0;
    this.shadows = quality.shadows;
    this.betterShadows = ((quality.look ?? 0) & LOOK_SHADOWS) !== 0;
    this.contacts = ((quality.look ?? 0) & Look.contact) !== 0;
    this.frame.tracks.on = ((quality.look ?? 0) & Look.tracks) !== 0;
    this.shadowMapSize = this.betterShadows ? FINE_SHADOW_MAP : quality.shadowMapSize;
    this.frame.groundShaded = quality.shadows === "map" && quality.groundShade;
    this.lightMapSize = quality.lightMapSize;
    this.frame.lights.calm = ((quality.look ?? 0) & Look.glow) !== 0;
    this.featureBatches.dirty = true; // which are drawn for their shadow
    this.frame.trails.setWakesOnly(!quality.smokeTrails);
    this.frame.clouds.full = quality.smokeClouds;
    this.frame.clouds.ordinary = ((quality.look ?? 0) & Look.blasts) !== 0;
    this.frame.clouds.style = quality.blasts ?? "fire";
    this.frame.fires.full = quality.smokeClouds;
    this.frame.water.full = quality.smokeClouds;
    this.frame.snow.full = quality.smokeClouds;
    this.frame.shards.full = quality.smokeClouds;
    this.frame.showCraters = quality.craters;
  }

  private readonly felledTrees = new FelledTrees((def) => this.featureDefs[def]?.height ?? 0);

  // Whether features are drawn.
  get showFeatures(): boolean {
    return this.featuresShown;
  }

  set showFeatures(on: boolean) {
    this.featuresShown = on;
    this.frame.wreckBeams.dirty = true;
    this.featureBatches.dirty = true;
  }

  private get shownFeatures(): LiveFeatures {
    return this.featuresShown ? this.liveFeatures : NO_FEATURES;
  }

  private readonly colourOf = (team: number): ArrayLike<number> =>
    this.teams[team]?.colour ?? NO_COLOUR;

  // How far from the camera features are drawn (world units).
  get featureDistance(): number {
    return this.featureBatches.drawDistance;
  }

  set featureDistance(distance: number) {
    this.featureBatches.drawDistance = distance;
    this.featureBatches.dirty = true;
  }

  /** Reads what is new, places the camera and builds this frame (at time `now`, ms). */
  build(now: number, camera: OrbitCamera, size: ViewSize): Frame {
    this.lod.now = now;
    this.read(now);
    this.place(camera, size);
    const visibility = this.showUnits ? this.teamView : NO_UNITS;
    this.buildInstances(now, visibility);
    this.buildMinimap(now, camera, size, visibility);
    return this.frame;
  }

  // Reads the tables, a new simulation frame if there is one, the playback
  // state (after the frame: it says the frame's epoch) and the view.
  private read(now: number): void {
    this.readTables();
    const profile = this.readProfile;
    profile.begin();
    if (this.reader.readLatest(this.copy)) {
      this.reader.readPlayback(this.playback);
      profile.mark();
      this.growUnits();
      this.readFrame(now);
      profile.mark();
      this.poses.update(this.mirror, this.units);
      profile.mark();
      this.readShots();
      profile.mark();
      this.readFeatures();
      this.felledTrees.read(this.events, this.epoch, this.features);
      this.wreckFires.read(this.events, this.epoch, this.sight);
      profile.mark();
      this.reader.readBuilders(this.builders);
      this.streams.reserve(this.builders.count);
      profile.mark();
      this.simFramesSeen++;
      this.listener?.frameRead();
      profile.mark();
    } else {
      profile.frames--;
      this.reader.readPlayback(this.playback);
    }
    this.pastWakes.lay(this.copy);
    this.clock.setPlayback(this.playback, now);
    this.reader.readView(this.view);
    this.followSight();
    this.readTerrain();
    this.uniforms.setView(this.view);
    this.fog.update(this.view, now);
    this.uniforms.setFogBlend(this.fog.t);
    this.uniforms.setCoverageView(this.coverageView);
  }

  // Room for the units of the frame just copied: for each (by its place in the
  // frame) and for the largest id in it. Growth is here, between the frames,
  // never while one is drawn (growth.ts).
  private growUnits(): void {
    const slots = this.copy.unitCount;
    const ids = this.copy.idLimit();
    const { shadowShapes, groundPlates, unitContacts, rings } = this.frame;
    const drawn = [this.units, shadowShapes, groundPlates, unitContacts, rings, this.minimap];
    for (const perUnit of drawn) perUnit.reserve(slots);
    const { mirror, poses, selection, view, levelledGround } = this;
    for (const perId of [mirror, poses, selection, view, levelledGround]) perId.reserve(ids);
    this.units.reserveIds(ids);
  }

  // The frame just copied: its epoch (a new one restarts what carries over
  // from the time before), the clock and the units.
  private readFrame(now: number): void {
    const epoch = frameEpoch(this.copy.published, this.playback);
    const restart = epoch !== this.epoch;
    this.epoch = epoch;
    if (restart) this.restart();
    if (restart) this.pastWakes.jumped(this.copy.frame);
    this.clock.frameRead(this.copy.frame, now, restart);
    this.mirror.apply(this.copy);
    this.unitStates.read(this.mirror);
    this.frame.orbs.reserveFor(this.mirror);
    this.wakes.advance(this.mirror, this.cloaked);
    if (this.mirror.count > 0) this.frame.tracks.advance(this.mirror, this.cloaked);
    this.frame.jets.reserveFor(this.mirror);
  }

  // Time did not follow on (a seek, a restart, a jump while paused):
  // before the new epoch's first frame is applied, everything that carries
  // state from one frame to the next starts afresh. The clock draws that
  // frame as it is.
  private restart(): void {
    this.restarts++;
    this.selection.restart(this.mirror); // before the mirror forgets the definitions
    this.mirror.restart(); // no unit continues: each starts where the frame has it
    this.poses.restart(); // so does each unit's pose
    this.unitStates.restart();
    this.unitBars.restart();
    this.wreckBars.restart();
    this.frame.marks.restart();
    this.projectiles.restart(); // every projectile slot is read again
    this.frame.projectiles.restart();
    this.frame.effects.restart(); // the effects drawn go; only the epoch's events are taken
    this.frame.trails.restart(); // so do the trails; each projectile's starts again
    this.frame.beams.restart(); // and the laser beams
    this.frame.sparks.restart(); // and their sparks
    this.frame.lights.restart(); // and the lights of explosions
    this.frame.clouds.restart(); // and the blasts and launch clouds
    this.splashes.restart(); // and the splashes
    this.wakes.restart(); // and wakes
    this.frame.tracks.restart(); // and tracks
    this.felledTrees.restart(); // the trees that fall or burn
    this.wreckFires.restart(); // and the wrecks that do
    this.reader.copyTerrain(this.terrain, this.levelledGround.restart());
    this.groundKnown = true;
    this.frame.fires.restart();
    this.sightWatch.restart(this.view);
    this.frame.craters.restart();
    this.fog.restart(); // the fog is shown at once, and the next grid
    this.details.restart(); // the unit's details are asked again, for the time now
    this.orders.restart(); // the queues kept are from the time before
  }

  // The camera's uniforms and the level of detail's view.
  private place(
    camera: OrbitCamera,
    { width, height, pixelRatio, screenSide = 0 }: ViewSize,
  ): void {
    const u = this.uniforms;
    camera.viewProjection(u.data, width / height);
    const markerPixels = this.markerPixels * pixelRatio;
    u.setViewport(width, height, markerPixels, camera.fovY);
    // Icons off: a unit still without its model stays a box at its size, not a square marker.
    u.setMarkers(!iconsOff(this.iconRule));
    u.setBars(this.barScale, this.barHeight);
    u.setLooks(this.selectionAlpha, this.fogStrength);
    u.setEye(camera.eye);
    const distance = camera.distance;
    u.setHaze(distance * HAZE_START, distance * HAZE_RANGE, HAZE_MOST);
    this.lod.pixelsPerUnit = height / 2 / Math.tan(camera.fovY / 2);
    this.lod.markerPixels = markerPixels;
    this.lod.viewWidth = width;
    this.lod.viewHeight = height;
    this.units.setDetail(this.levelErrorPixels * pixelRatio);
    this.lod.iconSide = iconSide(width, height, pixelRatio, screenSide);
    this.lod.groundDistance = camera.distance;
    this.placeShadows(camera);
    this.placeLights(camera);
    this.terrainLod.choose(this.lod.viewProjection, camera.eye, this.lod.pixelsPerUnit);
    this.edgeView.choose(this.lod.viewProjection);
    this.orderWorld.pixelsPerUnit = this.lod.pixelsPerUnit;
    this.orderWorld.eye.set(camera.eye);
    this.orderWorld.viewProjection.set(this.lod.viewProjection);
    this.frame.orders.pixelRatio = pixelRatio;
    this.markView.pixelsPerUnit = this.lod.pixelsPerUnit;
    this.markView.pixelRatio = pixelRatio;
  }

  // The shadow map's view of the ground the camera sees, and what beside the picture casts into it.
  private placeShadows(camera: OrbitCamera): void {
    const mapped = this.shadows === "map";
    const sun = this.uniforms.shadowSun;
    this.frame.shadowMapSize = mapped ? this.shadowMapSize : 0;
    this.frame.softShadows = mapped && this.betterShadows;
    this.casters.follow(mapped ? sun : null);
    if (mapped) {
      const ground = camera.target[1] as number;
      const { viewProjection } = this.lod;
      this.shadowView.look(viewProjection, camera, ground, sun, this.shadowMapSize);
    }
    this.uniforms.setShadow(mapped ? this.shadowView : null, this.shadowMapSize);
  }

  // The light map's view of the ground the camera sees.
  private placeLights(camera: OrbitCamera): void {
    if (this.lightMapSize === 0) return;
    const ground = camera.target[1] as number;
    this.lightView.look(this.lod.viewProjection, camera, ground, this.lightMapSize);
  }

  // The lights in view; with none there is no light map to draw, nor to read.
  private buildLights(shotTime: number): void {
    const { lights, projectiles, beams } = this.frame;
    const on = this.lightMapSize > 0;
    lights.build(on ? shotTime : Number.NEGATIVE_INFINITY, projectiles, beams, this.shownSight);
    this.frame.lightMapSize = lights.count > 0 ? this.lightMapSize : 0;
    this.uniforms.setLights(lights.count > 0 ? this.lightView.area : null);
  }

  // What shows at the water's surface.
  private buildWater(shotTime: number): void {
    const { water } = this.frame;
    water.clear();
    this.wakes.build(shotTime, this.foamSight, this.lod, water, this.hides);
    this.splashes.build(shotTime, this.shownSight, this.lod, water);
  }

  // The instances at the time drawn.
  private buildInstances(now: number, visibility: Visibility): void {
    const { mirror, frame } = this;
    const alpha = this.clock.alpha(now);
    frame.drawnFrame = this.clock.at(now);
    this.minimapUnits.alpha = alpha;
    this.uniforms.setPieceAlpha(alpha);
    this.uniforms.setShotTime(this.showShots ? frame.drawnFrame : Number.NEGATIVE_INFINITY);
    this.uniforms.setWaterTime(frame.drawnFrame);
    this.unitStates.advance(frame.drawnFrame);
    this.unitBars.advance(frame.drawnFrame);
    this.units.build(mirror, alpha, this.shapes, this.lod, this.poses, this.icons, visibility);
    this.wreckBars.write(this.wrecksSeen, this.lod, this.units);
    this.poses.catchUp(mirror, this.units.fresh, this.units.freshCount);
    frame.shadowShapes.count =
      this.shadows === "shapes" || this.betterShadows
        ? writeShadowShapes(this.units, this.shapes, frame.shadowShapes.data)
        : 0;
    frame.groundPlates.write(this.units);
    if (this.contacts) frame.unitContacts.write(this.units);
    else frame.unitContacts.count = 0;
    frame.tracks.build(frame.drawnFrame, this.foamSight, this.lod);
    frame.jets.build(this.jetUnits, alpha);
    frame.orbs.build(this.orbUnits, alpha);
    frame.marks.build(this.markUnits, this.markView, alpha);
    this.selection.writeRings(frame.rings, mirror, this.teamView, this.shapes, alpha);
    frame.ranges.write(mirror, this.teamView, alpha);
    frame.ghosts.build(this.poses);
    frame.shapes.write(mirror, this.teamView, alpha);
    if (this.showBuilds) this.streams.build(this.builders, this.streamUnits, alpha);
    else this.streams.count = 0;
    this.felledTrees.turnFalling(frame.drawnFrame, this.turnFeature);
    if (this.buildFeatures()) frame.featureBuilds++;
    frame.wreckBeams.update(this.features, this.shownFeatures, this.colourOf);
    this.buildOrders(alpha);
    const shotTime = this.showShots ? frame.drawnFrame : Number.NEGATIVE_INFINITY;
    this.projectileModels.build(frame.projectiles, shotTime, this.lod, this.sight, this.poses);
    frame.trails.update(frame.projectiles, shotTime);
    frame.beams.build(shotTime, this.shownSight);
    frame.sparks.build(shotTime, frame.beams, this.shownSight);
    frame.shards.build(frame.projectiles, shotTime, this.shownSight);
    if (this.showBuilds)
      addReclaimShards(frame.shards, this.builders, shotTime, this.shownSight, this.leftByUnit);
    this.buildLights(shotTime);
    frame.clouds.build(shotTime, this.shownSight);
    this.buildWater(shotTime);
    frame.snow.build(shotTime);
    frame.fires.update(shotTime);
    frame.craters.update(frame.drawnFrame);
  }

  // The selected units' queues (asked for whether drawn or not), one
  // selected unit's details (the unit view shows them) and, if shown, the lines.
  private buildOrders(alpha: number): void {
    this.orderWorld.alpha = alpha;
    this.details.follow(this.selection);
    this.orders.update(this.selection);
    const lines = this.frame.orders;
    if (!this.showOrders || !this.showUnits) {
      lines.clear();
      return;
    }
    lines.build(this.selectedQueues, this.orderWorld);
  }

  // The selected units (the first MAX_ORDER_UNITS) and their queues.
  private readonly selectedQueues: QueueSource = ((builder: FrameBuilder) => ({
    get size(): number {
      return Math.min(builder.selection.size, MAX_ORDER_UNITS);
    },
    idAt: (i: number): number => builder.selection.idAt(i),
    queueOf: (id: number) => builder.orders.queueOf(id),
  }))(this);

  // The selected units' queues, with their teams: the queued buildings are drawn as ghosts.
  private readonly queuedBuilds: QueuedBuilds = ((builder: FrameBuilder) => ({
    get size(): number {
      return builder.showOrders && builder.showUnits
        ? Math.min(builder.selection.size, MAX_ORDER_UNITS)
        : 0;
    },
    idAt: (i: number): number => builder.selection.idAt(i),
    queueOf: (id: number) =>
      builder.teamView.owns(builder.mirror.team[id] as number) ? builder.orders.queueOf(id) : null,
    teamOf: (id: number): number => builder.mirror.team[id] as number,
  }))(this);

  // A feature's place, if it is live.
  private readonly featurePlace = (id: number, out: Float32Array): boolean => {
    if (id >= this.features.capacity || !this.features.live(id)) return false;
    const at = id * FEATURE_RECORD_WORDS + FeatureWord.position;
    for (let k = 0; k < 3; k++) out[k] = this.features.floats[at + k] as number;
    return true;
  };

  private readonly wrecksSeen: WreckSource = ((builder: FrameBuilder) => ({
    get shapes(): DefShapes {
      return builder.featureShapes;
    },
    place: (id: number, out: Float32Array) =>
      builder.featurePlace(id, out) && builder.sight(out[0] as number, out[2] as number),
    def: (id: number) => builder.features.def(id),
  }))(this);

  private readonly turnFeature = (id: number, orientation: Float32Array): void =>
    this.featureBatches.turn(id, orientation);

  // A tree's size: its model's, once loaded; until then a guess from its definition's height.
  private readonly treeSize = (def: number): { height: number; radius: number } => {
    const reach = this.featureShapes.reachOf(def);
    if (reach > 0) {
      const { top, bottom } = this.featureShapes;
      return { height: (top[def] as number) - (bottom[def] as number), radius: reach };
    }
    const height = this.featureDefs[def]?.height || 20;
    return { height, radius: Math.max(6, height * 0.2) };
  };

  private readonly treeFires = new TreeFires(this.felledTrees, this.treeSize);
  private readonly wreckFires = new WreckFires();
  private readonly debrisTrails: DebrisTrails;
  private readonly leftByUnit = (feature: number): boolean =>
    this.features.live(feature) && this.wreckFires.ofUnit(this.features.def(feature));
  private readonly sightWatch = new SightWatch();
  // The ground is shown as it is, seen or not: when another view is shown, and from a jump to its first grid.
  private groundKnown = true;

  // Another view, or the first grid after a jump: which wrecks' fires and which craters are
  // seen is looked at again, and the fires laid anew.
  private followSight(): void {
    if (!this.sightWatch.changed(this.view)) return;
    this.wreckFires.lookAgain(this.sight);
    this.frame.craters.lookAgain(this.shownSight);
    this.groundKnown = true;
    this.frame.fires.restart();
  }

  // Whether the shown team sees world point (x, z): its grid's line of
  // sight, as the shots' shader tests it; everywhere without a team view.
  private readonly sight = (x: number, z: number): boolean =>
    !this.view.gridActive || (this.view.cellAt(x, z) & (GridBits.Los | GridBits.AirLos)) !== 0;

  private readonly shownSight: ShownSight = ((builder: FrameBuilder) => ({
    get allyTeam(): number {
      return builder.view.gridActive ? builder.view.allyTeam : NO_ALLY_TEAM;
    },
    sees: builder.sight,
    owns: (team: number) => builder.teamView.owns(team),
  }))(this);

  // The same for what units leave on the water: not where only aircraft are seen.
  private readonly inLos = (x: number, z: number): boolean =>
    !this.view.gridActive || (this.view.cellAt(x, z) & GridBits.Los) !== 0;

  private readonly foamSight = { sees: this.inLos, owns: this.shownSight.owns };

  // Whether unit `id` is there but hidden from the shown team (cloaked, or so it must be).
  private readonly hides = (id: number): boolean => {
    if (!this.mirror.alive(id) || this.isSeen(id)) return false;
    const { current } = this.mirror;
    const x = current[id * 4] as number;
    const z = current[id * 4 + 2] as number;
    return this.cloaked(id) || hidesAt(this.inLos, x, z);
  };

  // The ground as it was when the view was shown, or right after a jump, is known.
  private readonly groundSight = (x: number, z: number): boolean =>
    this.groundKnown || this.sight(x, z);

  private readonly shownTerrain = (rects: TerrainRect[], lost: boolean): TerrainRect[] =>
    this.unseenTerrain.shown(rects, this.groundSight, lost);

  // The terrain's changes the shown team sees, and those it did not see when they were made.
  // (A read the engine side's writing broke off is made again, the ground as well known as before.)
  private readTerrain(): void {
    const { reader, terrain } = this;
    const before = terrain.revision;
    reader.readTerrain(terrain, this.shownTerrain);
    const seen = this.unseenTerrain.seen(this.groundSight);
    if (seen.length > 0) reader.copyTerrain(terrain, seen);
    this.levelledGround.update(this.mirror, this.groundSight, terrain.since(before));
    if (terrain.read === reader.terrainWritten) this.groundKnown = this.sightWatch.awaitsGrid;
    this.terrainTiles.update(terrain);
  }

  // The minimap, if the page shows one: its dots and the camera's outline.
  private buildMinimap(
    now: number,
    camera: OrbitCamera,
    size: ViewSize,
    visibility: Visibility,
  ): void {
    const units = this.minimapUnits;
    units.visibility = visibility;
    units.sizes = this.frame.tables.unitSizes.data;
    this.minimap.build(size, units, this.lod.viewProjection, camera.target[1] as number, now);
  }

  private isSeen(id: number): boolean {
    return this.teamView.modeOf(id, this.mirror.team[id] as number) === Seen.Visible;
  }

  // Rebuilds the feature instances if the features, their models or the
  // camera changed; returns whether it did.
  private buildFeatures(): boolean {
    const view = this.lod.viewProjection;
    let moved = false;
    for (let k = 0; k < 16; k++) moved = moved || view[k] !== this.lastViewProjection[k];
    if (!moved && !this.featureBatches.dirty) return false;
    this.lastViewProjection.set(view);
    this.featureBatches.build(
      this.shownFeatures,
      this.featureShapes,
      this.featureAsShape,
      this.lod,
      this.poses,
    );
    this.frame.wreckPlates.write(this.featureBatches, this.featureBatches.keyBase);
    return true;
  }

  // The feature slots named by the latest events (all of them the first time).
  private readFeatures(): void {
    if (this.reader.readFeatures(this.features, this.events) === 0) return;
    const ids = this.features.capacity;
    this.liveFeatures.reserve(ids);
    this.featureBatches.reserveIds(ids);
    this.liveFeatures.update(this.features);
    this.frame.wreckBeams.dirty = true;
    this.featureBatches.reserve(this.liveFeatures.count);
    this.frame.wreckPlates.reserve(this.liveFeatures.count);
    this.featureBatches.refresh(this.features);
    this.listener?.featuresChanged(this.features.changed, this.features.changedCount);
  }

  // The projectile slots and the events that changed since the last frame read.
  private readShots(): void {
    const { frame, shotStats } = this;
    this.reader.readProjectiles(this.projectiles);
    frame.projectiles.reserve(this.projectiles.capacity);
    frame.trails.reserve(this.projectiles.capacity);
    frame.clouds.reserve(this.projectiles.capacity);
    this.projectileModels.reserve(this.projectiles.capacity);
    frame.clouds.takeLandings(frame.projectiles, this.projectiles, this.reader.latestFrame());
    frame.projectiles.decode(this.projectiles);
    this.debrisTrails.follow(frame.projectiles);
    this.reader.readEvents(this.events);
    this.splashes.takeEvents(this.events, this.epoch, this.copy);
    frame.effects.decode(this.events, this.epoch);
    frame.beams.takeEvents(this.events, this.epoch);
    frame.sparks.takeEvents(this.events, this.epoch);
    frame.lights.takeEvents(this.events, this.epoch);
    frame.clouds.takeEvents(this.events, this.epoch, this.splashes);
    frame.craters.takeEvents(this.events, this.epoch, this.shownSight);
    frame.clouds.follow(frame.projectiles, this.reader.latestFrame());
    this.onEvents?.(this.events, this.epoch);
    shotStats.slotsDrawn = frame.projectiles.slots;
    shotStats.live = frame.projectiles.live;
    shotStats.liveMax = Math.max(shotStats.liveMax, shotStats.live);
    shotStats.eventsLastFrame = frame.effects.count;
    shotStats.eventsMax = Math.max(shotStats.eventsMax, frame.effects.count);
    shotStats.eventsLost = frame.effects.lost;
  }

  /**
   * (checks) The trails as playing through `earlier` dumps of the same game,
   * oldest first, would have laid them: a single dump holds each projectile's
   * latest keyframe only, so its trail before a correction is not in it. The
   * blasts and launches in them are taken too (a dump holds only its latest
   * events, and a launch's keyframe only until the turn).
   */
  layTrailsThrough(earlier: readonly InterfaceReader[]): void {
    const { trails, clouds, craters } = this.frame;
    trails.restart();
    let last = new ProjectileInstances();
    for (const reader of earlier) {
      const copy = new ProjectileCopy(this.projectiles.capacity);
      reader.readProjectiles(copy);
      const shots = new ProjectileInstances(copy.capacity);
      shots.decode(copy);
      clouds.takeLandings(last, copy, reader.latestFrame());
      last = shots;
      trails.reserve(copy.capacity);
      trails.update(shots, reader.latestFrame());
      const events = new EventCopy(EFFECT_CAPACITY);
      reader.readEvents(events);
      clouds.reserve(copy.capacity);
      const units = new FrameCopy();
      reader.readLatest(units);
      this.splashes.takeEvents(events, this.epoch, units);
      clouds.takeEvents(events, this.epoch, this.splashes);
      craters.takeEvents(events, this.epoch, this.shownSight);
      clouds.follow(shots, reader.latestFrame());
    }
    clouds.takeLandings(last, this.projectiles, this.reader.latestFrame());
    clouds.follow(this.frame.projectiles, this.reader.latestFrame()); // the turns since
    this.pastWakes.layThrough([...earlier, this.reader].map(latestUnits));
  }

  /** Starts a new window for the shots' peaks (liveMax, eventsMax). */
  resetShotPeaks(): void {
    this.shotStats.liveMax = this.shotStats.live;
    this.shotStats.eventsMax = 0;
  }

  // The tables (unit definitions, icon types, weapons, features, teams), again
  // whenever the engine side changed them.
  private readTables(): void {
    const { tables } = this.frame;
    const defs = this.tables.unitDefs.poll();
    if (defs) {
      this.unitDefs = defs;
      tables.setUnitDefs(defs);
      this.setFootprints(defs);
      this.levelledGround.setDefs(defs);
      this.frame.groundPlates.setDefs(defs);
      this.frame.unitContacts.setDefs(defs);
      this.frame.jets.setDefs(defs);
      this.frame.orbs.setDefs(defs);
      this.splashes.setUnitDefs(defs);
      this.wakes.setDefs(defs);
      this.frame.tracks.setDefs(defs);
      this.pastWakes.again();
      this.frame.marks.setDefs(defs);
    }
    const icons = this.tables.iconTypes.poll();
    if (icons) this.iconTypes = icons;
    if (defs || icons) this.icons.setTables(this.iconTypes, this.unitDefs);
    const weapons = this.tables.weaponDefs.poll();
    if (weapons) {
      this.weaponDefs = weapons;
      this.setShotLooks();
      this.projectileModels.setWeapons(weapons);
      this.frame.beams.setWeapons(weapons);
      this.frame.sparks.setWeapons(weapons);
      this.frame.lights.setWeapons(weapons);
      this.frame.clouds.setWeapons(weapons, this.map.hasWater);
      this.splashes.setWeapons(weapons, this.map.hasWater);
      this.felledTrees.setWeapons(weapons);
      this.frame.craters.setWeapons(weapons, this.map.voidWater);
    }
    const features = this.tables.featureDefs.poll();
    if (features) this.setFeatureDefs(features);
    if (defs || features) this.frame.wreckBeams.setDefs(this.featureDefs, this.unitDefs);
    if (defs || weapons || features)
      this.wreckFires.setDefs(this.featureDefs, this.unitDefs, this.weaponDefs);
    const teams = this.tables.teams.poll();
    if (teams) this.setTeams(teams);
  }

  // Half footprints by definition, for the orders' build marks.
  private setFootprints(defs: UnitDefInfo[]): void {
    const halves = new Float32Array(Math.max(1, defs.length) * 2);
    defs.forEach((d, i) => {
      halves[i * 2] = d.footprintX / 2;
      halves[i * 2 + 1] = d.footprintZ / 2;
    });
    this.orderWorld.footprints = halves;
  }

  /** Draws each ally team in one colour (ally-colours.ts), or each team in its own. */
  setOneColourPerAllyTeam(on: boolean): void {
    this.allyColours = on;
    this.setTeams(this.readTeams);
  }

  private setTeams(teams: TeamInfo[]): void {
    this.readTeams = teams;
    this.teams = this.allyColours ? oneColourPerAllyTeam(teams) : teams;
    this.frame.tables.setTeamColours(this.teams.map((t) => t.colour));
    this.frame.wreckBeams.dirty = true;
    this.teamView.setAllyTeams(teams.map((t) => t.allyTeam));
  }

  private setFeatureDefs(defs: FeatureDefInfo[]): void {
    this.featureDefs = defs;
    this.frame.tables.setFeatureDefs(defs);
    this.frame.wreckPlates.setDefs(defs);
    defs.forEach((def, id) => {
      if (id >= this.featureAsShape.length) return;
      this.featureAsShape[id] = def.present && def.tree && !def.notDrawn ? 1 : 0;
      if (this.featureShapes.hasModel[id] !== 1)
        this.featureShapes.set(id, [0, def.tree ? 24 : 8, 0], def.tree ? 24 : 8, false);
    });
    this.featureBatches.dirty = true;
    this.listener?.featureDefsRead();
  }

  /**
   * A model on the backend under `key` (a unit definition, or keyBase + a
   * feature definition): its units are drawn as it, posed (a model with more
   * pieces than the interface can carry stays a box); a feature definition's
   * features in its rest pose.
   */
  addModel(key: number, mesh: ModelMesh): void {
    const { bounds } = mesh;
    const { keyBase } = this.featureBatches;
    if (key >= this.projectileModels.keyBase) {
      if (this.poses.addModel(key, mesh.parents, mesh.offsets))
        this.projectileModels.modelLoaded(key, mesh.drawRadius, meshExtent(mesh.bounds));
      return;
    }
    if (key >= keyBase) {
      const def = key - keyBase;
      if (def >= this.featureShapes.count || !this.poses.addModel(key, mesh.parents, mesh.offsets))
        return;
      this.featureShapes.set(def, bounds.centre, bounds.radius, true, bounds.min[1], bounds.max[1]);
      this.featureShapes.setBox(def, bounds.min, bounds.max);
      this.treeFires.sizesChanged();
      this.featureBatches.dirty = true;
      return;
    }
    if (key >= this.shapes.count || !this.poses.addModel(key, mesh.parents, mesh.offsets)) return;
    this.shapes.set(key, bounds.centre, bounds.radius, true, bounds.min[1], bounds.max[1]);
    this.shapes.setBox(key, bounds.min, bounds.max, selectionScale(this.unitDefs[key]));
    this.frame.tracks.modelLoaded(key, mesh.pieceNames);
    this.shapes.wear[key] = wearRule(this.unitDefs[key]?.name ?? "");
    this.poses.adopt(this.mirror, key);
    this.frame.jets.modelLoaded(key, mesh.pieceNames);
    if (this.frame.orbs.modelLoaded(key, mesh.pieceNames)) this.frame.orbs.reserveFor(this.mirror);
    if (this.wakes.modelLoaded(key, pieceSpots(mesh))) this.pastWakes.again();
    this.frame.jets.reserveFor(this.mirror);
  }

  /** What ships and hovercraft leave on the water; no unit leaves foam before. */
  setWakes(table: WakeTable): void {
    this.wakes.setTable(table);
    this.frame.tracks.setAfloat(table);
    this.pastWakes.again();
  }

  /** Where units were before each jump in time (past-wakes.ts), if the source of the frames knows. */
  setUnitsBefore(source: () => readonly UnitsAt[]): void {
    this.pastWakes.source = () => (this.map.hasWater || this.frame.tracks.on ? source() : []);
  }

  /** Which effects weapons have in flight; their shots look as the rules guess before (weapon-looks.ts). */
  setWeaponTable(table: WeaponTable): void {
    this.weaponTable = table;
    this.setShotLooks();
  }

  private setShotLooks(): void {
    this.frame.tables.setWeaponDefs(this.weaponDefs, this.weaponTable);
    this.frame.trails.setWeapons(this.weaponDefs, this.weaponTable);
  }

  /** Which aircraft have which jet flames; none is drawn before. */
  setJets(table: JetTable): void {
    this.frame.jets.setTable(table);
    this.frame.jets.reserveFor(this.mirror);
  }

  /** Which units have which orbs; none is drawn before. */
  setOrbs(table: OrbTable): void {
    this.frame.orbs.setTable(table);
    this.frame.orbs.reserveFor(this.mirror);
  }

  /** How dark the ground is under which wreck; it is as it was before. */
  setWreckPlates(table: WreckTable): void {
    this.frame.wreckPlates.setPlates(table);
    this.featureBatches.dirty = true;
  }

  /** The unit definitions that are factories: a click on a unit inside one picks the unit. */
  setFactories(defs: Iterable<number>): void {
    this.mark(this.shapes.factory, defs);
  }

  /** The unit definitions whose damage is not shown to a team's enemies. */
  setHidingDamage(defs: Iterable<number>): void {
    this.mark(this.shapes.hidesDamage, defs);
  }

  // Sets the flag of these definitions, and of no others.
  private mark(flags: Uint8Array, defs: Iterable<number>): void {
    flags.fill(0);
    for (const def of defs) if (def < this.shapes.count) flags[def] = 1;
  }

  /** The unit drawn at canvas pixel (x, y) in the last frame (nearest the camera), or -1. */
  pick(x: number, y: number): number {
    return this.units.pickAt(this.mirror, this.shapes, this.lod, x, y);
  }

  /** The feature drawn at canvas pixel (x, y) in the last frame (nearest the camera), or -1. */
  pickFeature(x: number, y: number): number {
    return this.featureBatches.pickAt(this.shownFeatures, this.featureShapes, this.lod, x, y);
  }

  /** The units drawn in the last frame with their middle in the canvas box (pixels). */
  pickBox(box: readonly [number, number, number, number]): number[] {
    const out = new Uint32Array(this.mirror.count);
    const n = this.units.pickBox(this.mirror, this.shapes, this.lod, box, out);
    return Array.from(out.subarray(0, n));
  }

  // The middle of a unit as the last frame has it; null for one that is not there or not seen.
  unitPlace(id: number): [number, number, number] | null {
    const at = new Float32Array(3);
    return this.orderWorld.unitAt(id, at) ? (Array.from(at) as [number, number, number]) : null;
  }

  // Where a world point is in the last frame drawn: pixels from the top left
  // of a view `width` by `height`, and the depth in clip space; null behind the camera.
  screenPoint(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
  ): { x: number; y: number; depth: number } | null {
    if (clipW(this.lod.viewProjection, x, y, z) <= 0) return null;
    const ndc = project(this.lod.viewProjection, x, y, z, new Float32Array(3));
    return { x: ((ndc[0] + 1) / 2) * width, y: ((1 - ndc[1]) / 2) * height, depth: ndc[2] };
  }
}

// How much BAR enlarges a unit's selection volume (gamedata/unitdefs_post.lua enlargeSelectionVolumes):
// 1.15 for what does not move, 1.22 for the rest.
const STATIC_SELECTION_SCALE = 1.15;
const MOBILE_SELECTION_SCALE = 1.22;
function selectionScale(def: UnitDefInfo | undefined): number {
  return def?.building ? STATIC_SELECTION_SCALE : MOBILE_SELECTION_SCALE;
}

// The radius of a sphere about the model's origin that holds the bounds' sphere.
function meshExtent({ centre, radius }: Bounds): number {
  return Math.hypot(centre[0], centre[1], centre[2]) + radius;
}

function latestUnits(reader: InterfaceReader): FrameCopy {
  const units = new FrameCopy();
  reader.readLatest(units);
  return units;
}
