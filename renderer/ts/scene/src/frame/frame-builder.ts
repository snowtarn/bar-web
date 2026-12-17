// The frame builder: from the interface reader's state to what to draw this
// frame (frame.ts), with no GPU in it. Per animation frame it reads the
// tables again if they changed, the latest simulation frame if there is a new
// one (units, pieces, shots, features, builders), the playback state and the
// view; then it places the camera and builds the frame at the time the
// playback clock gives (from the source's speed, pause and seek
// epoch; a new epoch resets, in `restart`, what carries over between frames):
// uniforms, culled and sorted unit instances, health bars, icons, blob
// shadows, selection rings, nano streams and (when they or the camera
// changed) the features. A backend uploads and draws the result.

import type { OrbitCamera } from "../camera/orbit-camera.ts";
import { ReadProfile } from "../diagnostics/read-profile.ts";
import { CloudInstances } from "../effects/clouds.ts";
import { ProjectileModels } from "../effects/projectile-models.ts";
import {
  EFFECT_CAPACITY,
  EffectInstances,
  ProjectileInstances,
  type ShotStats,
} from "../effects/shot-instances.ts";
import { TRAIL_CAPACITY, TrailInstances } from "../effects/smoke-trails.ts";
import { FogBlend } from "../fog/fog-blend.ts";
import { clipW, project } from "../math/mat4.ts";
import type { Bounds, ModelMesh } from "../models/model-mesh.ts";
import { PaletteStore } from "../models/palette-store.ts";
import { DEFAULT_SELECTION_ALPHA, writeBlobs } from "../overlays/discs.ts";
import type { QueuedBuilds } from "../overlays/ghosts.ts";
import { Minimap, type MinimapUnits } from "../overlays/minimap.ts";
import { MAX_ORDER_UNITS, OrderBook } from "../overlays/order-book.ts";
import type { QueueSource } from "../overlays/order-lines.ts";
import { FrameOrderWorld } from "../overlays/order-world.ts";
import { Selection } from "../overlays/selection.ts";
import { DetailsRequest } from "../reader/details-request.ts";
import { FeatureCopy } from "../reader/feature-copies.ts";
import {
  BuilderCopy,
  FrameCopy,
  type InterfaceReader,
  newPlaybackState,
  type PlaybackState,
} from "../reader/interface-reader.ts";
import { FEATURE_RECORD_WORDS, FeatureWord, GridBits } from "../reader/layout.ts";
import type {
  FeatureDefInfo,
  IconTypeInfo,
  MapInfoRecord,
  TeamInfo,
  UnitDefInfo,
  WeaponDefInfo,
} from "../reader/records.ts";
import { EventCopy, ProjectileCopy } from "../reader/shot-copies.ts";
import { type TableWatches, tableWatches } from "../reader/table-watch.ts";
import { ViewCopy } from "../reader/view-copy.ts";
import { surroundings } from "../terrain/map-surroundings.ts";
import type { TerrainCopy } from "../terrain/terrain-copy.ts";
import { TerrainLod } from "../terrain/terrain-lod.ts";
import { TerrainTiles } from "../terrain/terrain-tiles.ts";
import { type MapTerms, type WaterLook, waterLook } from "../terrain/water-look.ts";
import { BuildStreams, type StreamUnits } from "../units/build-streams.ts";
import { FeatureBatches, LiveFeatures } from "../units/feature-batches.ts";
import { IconAtlas } from "../units/icon-atlas.ts";
import { DEFAULT_ICON_RULE, type IconRule, iconSide } from "../units/icon-rule.ts";
import { streamUnits } from "../units/stream-units.ts";
import { DefShapes, type LodView, UnitBatches } from "../units/unit-batches.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { UnitPoses } from "../units/unit-poses.ts";
import { NO_UNITS, Seen, TeamView, type Visibility } from "../units/unit-visibility.ts";
import { DEFAULT_PRESET, preset, type Quality } from "../viewer/quality.ts";
import { oneColourPerAllyTeam } from "./ally-colours.ts";
import { Frame } from "./frame.ts";
import { FrameUniforms, type Heightmap } from "./frame-uniforms.ts";
import { MIN_SLOTS } from "./growth.ts";
import { frameEpoch, PlaybackClock } from "./playback-clock.ts";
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
  /** The tiles drawn and their levels, chosen for each frame's camera. */
  private readonly terrainLod: TerrainLod;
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
  featureDefs: FeatureDefInfo[] = [];
  readonly mirror: UnitMirror;
  readonly poses: UnitPoses;
  readonly units: UnitBatches;
  readonly shapes: DefShapes;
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
  private blobShadows = preset(DEFAULT_PRESET).blobShadows;
  private smokeTrails = preset(DEFAULT_PRESET).smokeTrails;
  private readonly featureAsShape: Uint8Array; // drawn as a shape when it has no model
  private readonly lastViewProjection = new Float32Array(16);
  private iconTypes: IconTypeInfo[] = [];
  private readonly reader: InterfaceReader;
  private readonly copy: FrameCopy;
  private readonly tables: TableWatches;
  private readonly streams: BuildStreams;
  private readonly streamUnits: StreamUnits;
  private readonly minimapUnits: MinimapUnits;

  // slots: the units, features and projectiles the arrays have room for to
  // begin with (they grow with the game).
  constructor(reader: InterfaceReader, slots = MIN_SLOTS) {
    this.reader = reader;
    const grid = reader.viewGrid();
    this.view = new ViewCopy(slots, grid.width, grid.height, grid.cellSize);
    this.teamView = new TeamView(this.view);
    this.terrain = reader.terrainCopy();
    this.heightmap = {
      heights: this.terrain.heights,
      width: reader.heightmapWidth,
      height: reader.heightmapHeight,
      squareSize: reader.squareSize,
    };
    this.uniforms = new FrameUniforms(this.heightmap);
    this.terrainTiles = new TerrainTiles(this.heightmap, this.terrain.revision);
    this.terrainLod = new TerrainLod(this.terrainTiles, reader.squareSize);
    this.map = reader.mapInfo();
    this.ownWater = reader.water();
    this.setWaterLook(null);
    const around = surroundings(this.map);
    this.uniforms.setSurroundings(around);
    this.uniforms.setLighting(reader.lighting());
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
    };
    this.tables = tableWatches(reader);
    const s = reader.squareSize;
    this.minimap = new Minimap(
      slots,
      (reader.heightmapWidth - 1) * s,
      (reader.heightmapHeight - 1) * s,
    );
    this.frame = new Frame({
      heightmap: this.heightmap,
      terrain: this.terrain,
      terrainLod: this.terrainLod,
      uniforms: this.uniforms,
      units: this.units,
      features: this.featureBatches,
      projectileModels: this.projectileModels,
      streams: this.streams,
      projectiles: new ProjectileInstances(slots),
      effects: new EffectInstances(EFFECT_CAPACITY),
      trails: new TrailInstances(TRAIL_CAPACITY, slots),
      clouds: new CloudInstances(this.heightmap, slots),
      view: this.view,
      fog: this.fog,
      minimap: this.minimap,
      palette,
      tables: new DrawTables(),
    });
    this.frame.effects.blasts = this.frame.clouds;
    this.frame.ghosts.follow(this.queuedBuilds);
    this.frame.mapEdge = around.extension;
    this.streamUnits = streamUnits({
      mirror: this.mirror,
      poses: this.poses,
      shapes: this.shapes,
      palette,
      shown: (id) => this.showUnits && this.isSeen(id),
    });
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

  /** The quality settings' parts that are frame data: shader effects, blob shadows, trails. */
  setQuality(quality: Quality): void {
    this.uniforms.setQuality(quality);
    this.terrainLod.budget = quality.terrainCells;
    this.projectileModels.minPixels = quality.projectileModelPixels;
    this.blobShadows = quality.blobShadows;
    if (this.smokeTrails && !quality.smokeTrails) this.frame.trails.restart();
    this.smokeTrails = quality.smokeTrails;
    this.frame.clouds.full = quality.smokeClouds;
    this.frame.showCraters = quality.craters;
  }

  // Whether features are drawn.
  get showFeatures(): boolean {
    return this.featuresShown;
  }

  set showFeatures(on: boolean) {
    this.featuresShown = on;
    this.featureBatches.dirty = true;
  }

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
    this.clock.setPlayback(this.playback, now);
    this.reader.readTerrain(this.terrain);
    this.terrainTiles.update(this.terrain);
    this.reader.readView(this.view);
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
    for (const perUnit of [this.units, this.frame.blobs, this.frame.rings, this.minimap])
      perUnit.reserve(slots);
    for (const perId of [this.mirror, this.poses, this.selection, this.view]) perId.reserve(ids);
    this.units.reserveIds(ids);
  }

  // The frame just copied: its epoch (a new one restarts what carries over
  // from the time before), the clock and the units.
  private readFrame(now: number): void {
    const epoch = frameEpoch(this.copy.published, this.playback);
    const restart = epoch !== this.epoch;
    this.epoch = epoch;
    if (restart) this.restart();
    this.clock.frameRead(this.copy.frame, now, restart);
    this.mirror.apply(this.copy);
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
    this.projectiles.restart(); // every projectile slot is read again
    this.frame.effects.restart(); // the effects drawn go; only the epoch's events are taken
    this.frame.trails.restart(); // so do the trails; each projectile's starts again
    this.frame.clouds.restart(); // and the blasts and launch clouds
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
    u.setBars(this.barScale, this.barHeight);
    u.setLooks(this.selectionAlpha, this.fogStrength);
    u.setEye(camera.eye);
    const distance = camera.distance;
    u.setHaze(distance * HAZE_START, distance * HAZE_RANGE, HAZE_MOST);
    this.lod.pixelsPerUnit = height / 2 / Math.tan(camera.fovY / 2);
    this.lod.markerPixels = u.markers ? markerPixels : 0;
    this.lod.viewWidth = width;
    this.lod.viewHeight = height;
    this.lod.iconSide = iconSide(width, height, pixelRatio, screenSide);
    this.lod.groundDistance = camera.distance;
    this.terrainLod.choose(this.lod.viewProjection, camera.eye, this.lod.pixelsPerUnit);
    this.orderWorld.pixelsPerUnit = this.lod.pixelsPerUnit;
    this.orderWorld.eye.set(camera.eye);
    this.frame.orders.pixelRatio = pixelRatio;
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
    this.units.build(mirror, alpha, this.shapes, this.lod, this.poses, this.icons, visibility);
    this.poses.catchUp(mirror, this.units.fresh, this.units.freshCount);
    const casts = frame.tables.blobCasts;
    frame.blobs.count = this.blobShadows
      ? writeBlobs(this.units, this.shapes, casts, frame.blobs.data)
      : 0;
    this.selection.writeRings(frame.rings, mirror, this.teamView, this.shapes, alpha);
    frame.ranges.write(mirror, this.teamView, alpha);
    frame.ghosts.build(this.poses);
    frame.shapes.write(mirror, this.teamView, alpha);
    if (this.showBuilds) this.streams.build(this.builders, this.streamUnits, alpha);
    else this.streams.count = 0;
    if (this.buildFeatures()) frame.featureBuilds++;
    this.buildOrders(alpha);
    const shotTime = this.showShots ? frame.drawnFrame : Number.NEGATIVE_INFINITY;
    this.projectileModels.build(frame.projectiles, shotTime, this.lod, this.sight, this.poses);
    if (this.smokeTrails) frame.trails.update(frame.projectiles, shotTime);
    frame.clouds.build(shotTime);
    frame.craters.update(frame.drawnFrame);
  }

  // The selected units' queues (asked for whether drawn or not), one
  // selected unit's details (the unit view shows them) and, if shown, the lines.
  private buildOrders(alpha: number): void {
    this.details.follow(this.selection);
    this.orders.update(this.selection);
    const lines = this.frame.orders;
    if (!this.showOrders || !this.showUnits) {
      lines.count = 0;
      return;
    }
    this.orderWorld.alpha = alpha;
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
    queueOf: (id: number) => builder.orders.queueOf(id),
    teamOf: (id: number): number => builder.mirror.team[id] as number,
  }))(this);

  // A feature's place, if it is live.
  private readonly featurePlace = (id: number, out: Float32Array): boolean => {
    if (id >= this.features.capacity || !this.features.live(id)) return false;
    const at = id * FEATURE_RECORD_WORDS + FeatureWord.position;
    for (let k = 0; k < 3; k++) out[k] = this.features.floats[at + k] as number;
    return true;
  };

  // Whether the shown team sees world point (x, z): its grid's line of
  // sight, as the shots' shader tests it; everywhere without a team view.
  private readonly sight = (x: number, z: number): boolean =>
    !this.view.gridActive || (this.view.cellAt(x, z) & (GridBits.Los | GridBits.AirLos)) !== 0;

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
    const live = this.featuresShown ? this.liveFeatures : NO_FEATURES;
    this.featureBatches.build(live, this.featureShapes, this.featureAsShape, this.lod, this.poses);
    return true;
  }

  // The feature slots named by the latest events (all of them the first time).
  private readFeatures(): void {
    if (this.reader.readFeatures(this.features, this.events) === 0) return;
    const ids = this.features.capacity;
    this.liveFeatures.reserve(ids);
    this.featureBatches.reserveIds(ids);
    this.liveFeatures.update(this.features);
    this.featureBatches.reserve(this.liveFeatures.count);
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
    frame.projectiles.decode(this.projectiles);
    this.reader.readEvents(this.events);
    frame.effects.decode(this.events, this.epoch);
    frame.clouds.takeEvents(this.events, this.epoch);
    frame.craters.takeEvents(this.events, this.epoch);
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
    for (const reader of earlier) {
      const copy = new ProjectileCopy(this.projectiles.capacity);
      reader.readProjectiles(copy);
      const shots = new ProjectileInstances(copy.capacity);
      shots.decode(copy);
      trails.reserve(copy.capacity);
      trails.update(shots, reader.latestFrame());
      const events = new EventCopy(EFFECT_CAPACITY);
      reader.readEvents(events);
      clouds.reserve(copy.capacity);
      clouds.takeEvents(events, this.epoch);
      craters.takeEvents(events, this.epoch);
      clouds.follow(shots, reader.latestFrame());
    }
    clouds.follow(this.frame.projectiles, this.reader.latestFrame()); // the turns since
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
    }
    const icons = this.tables.iconTypes.poll();
    if (icons) this.iconTypes = icons;
    if (defs || icons) this.icons.setTables(this.iconTypes, this.unitDefs);
    const weapons = this.tables.weaponDefs.poll();
    if (weapons) {
      this.weaponDefs = weapons;
      tables.setWeaponDefs(weapons);
      this.projectileModels.setWeapons(weapons);
      this.frame.trails.setWeapons(weapons);
      this.frame.clouds.setWeapons(weapons);
      this.frame.craters.setWeapons(weapons, this.map.voidWater);
    }
    const features = this.tables.featureDefs.poll();
    if (features) this.setFeatureDefs(features);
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
    this.teamView.setAllyTeams(teams.map((t) => t.allyTeam));
  }

  private setFeatureDefs(defs: FeatureDefInfo[]): void {
    this.featureDefs = defs;
    this.frame.tables.setFeatureDefs(defs);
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
      this.featureBatches.dirty = true;
      return;
    }
    if (key >= this.shapes.count || !this.poses.addModel(key, mesh.parents, mesh.offsets)) return;
    this.shapes.set(key, bounds.centre, bounds.radius, true, bounds.min[1], bounds.max[1]);
    this.shapes.setBox(key, bounds.min, bounds.max, selectionScale(this.unitDefs[key]));
    this.poses.adopt(this.mirror, key);
  }

  /** The unit definitions that are factories: a click on a unit inside one picks the unit. */
  setFactories(defs: Iterable<number>): void {
    this.shapes.factory.fill(0);
    for (const def of defs) if (def < this.shapes.count) this.shapes.factory[def] = 1;
  }

  /** The unit drawn at canvas pixel (x, y) in the last frame (nearest the camera), or -1. */
  pick(x: number, y: number): number {
    return this.units.pickAt(this.mirror, this.shapes, this.lod, x, y);
  }

  /** The feature drawn at canvas pixel (x, y) in the last frame (nearest the camera), or -1. */
  pickFeature(x: number, y: number): number {
    const live = this.featuresShown ? this.liveFeatures : NO_FEATURES;
    return this.featureBatches.pickAt(live, this.featureShapes, this.lod, x, y);
  }

  /** The units drawn in the last frame with their middle in the canvas box (pixels). */
  pickBox(box: readonly [number, number, number, number]): number[] {
    const out = new Uint32Array(this.mirror.count);
    const n = this.units.pickBox(this.mirror, this.shapes, this.lod, box, out);
    return Array.from(out.subarray(0, n));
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
