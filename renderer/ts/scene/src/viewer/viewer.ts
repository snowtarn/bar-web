// The viewer: draws the render interface's state into a canvas every animation
// frame. The frame builder (frame-builder.ts) reads the interface and builds
// what to draw as plain data; a backend (backend.ts) uploads and draws it.
// This class ties the two to the camera, the asset loading and the page, and
// runs the loop. Models and icons are loaded in the background
// (asset-loading.ts); benchmarks are benchmark.ts's.

import { CameraInput, type CameraKeys, type CameraSettings } from "../camera/camera-input.ts";
import { type Viewport, viewRay } from "../camera/camera-touch.ts";
import { groundHit, heightmapTerrain } from "../camera/ground-hit.ts";
import { aimHeight, OrbitCamera } from "../camera/orbit-camera.ts";
import { WholeMap } from "../camera/whole-map.ts";
import { FrameStats } from "../diagnostics/frame-stats.ts";
import type { PixelImage } from "../diagnostics/pixel-census.ts";
import type { ReadProfile } from "../diagnostics/read-profile.ts";
import type { JetTable } from "../effects/jets.ts";
import type { OrbTable } from "../effects/orbs.ts";
import type { UnitsAt } from "../effects/past-wakes.ts";
import { effectCensus, type ShotStats } from "../effects/shot-instances.ts";
import type { WakeTable } from "../effects/wakes.ts";
import type { WeaponTable } from "../effects/weapon-effects.ts";
import type { Backend, BackendFactory, Lost } from "../frame/backend.ts";
import { type Colour, type Frame, SKY_COLOUR } from "../frame/frame.ts";
import { FrameBuilder, type ViewSize } from "../frame/frame-builder.ts";
import { type Lighting, Mode } from "../frame/frame-uniforms.ts";
import type { LevelAssets, LevelStats } from "../models/level-loader.ts";
import type { LoaderLimits, LoaderStats, ModelAssets, ModelStats } from "../models/model-loader.ts";
import type { Ghost } from "../overlays/ghosts.ts";
import type { PlateTable } from "../overlays/ground-plates.ts";
import { dotsInterval, type MinimapPlace } from "../overlays/minimap.ts";
import type { MinimapShape } from "../overlays/minimap-shapes.ts";
import type { RangeRing } from "../overlays/range-rings.ts";
import type { UnitMark } from "../overlays/unit-marks.ts";
import type { WreckTable } from "../overlays/wreck-plates.ts";
import { AssetChannel } from "../reader/asset-channel.ts";
import type { InterfaceReader, Playback, PlaybackState } from "../reader/interface-reader.ts";
import type {
  FeatureDefInfo,
  GroundRecord,
  MapInfoRecord,
  TeamInfo,
  UnitDefInfo,
  WeaponDefInfo,
} from "../reader/records.ts";
import { type EventCopy, livePositions } from "../reader/shot-copies.ts";
import type { SoundItemInfo } from "../reader/sound-records.ts";
import type { GameEventLog, TeamStatistics } from "../reader/statistics-records.ts";
import type { PlayerInfo, TeamStates, UnitDetails } from "../reader/team-records.ts";
import type { GroundTextures } from "../terrain/ground-data.ts";
import { heightAt, interpolatedHeight } from "../terrain/heights.ts";
import type { TextureData } from "../terrain/texture-data.ts";
import type { WaterLook } from "../terrain/water-look.ts";
import type { IconRule } from "../units/icon-rule.ts";
import type { UnitBar } from "../units/unit-bars.ts";
import type { DefShapes } from "../units/unit-batches.ts";
import type { PoseStats } from "../units/unit-poses.ts";
import type { UnitState } from "../units/unit-states.ts";
import type { WreckBar } from "../units/wreck-bars.ts";
import {
  AssetLoading,
  type CraterAssets,
  DEFAULT_LOAD_BYTES_PER_FRAME,
  type IconAssets,
} from "./asset-loading.ts";
import { Backlog } from "./backlog.ts";
import { type Benchmark, benchmark } from "./benchmark.ts";
import { CameraWatch, DrawRest } from "./draw-rest.ts";
import { type GpuMemory, gpuMemory } from "./gpu-memory.ts";
import { DEFAULT_PRESET, preset, type Quality } from "./quality.ts";
import type { RenderScale } from "./render-scale.ts";
import { type Drawn, drawnBy, FeaturesView, SightView, UnitsView } from "./viewer-state.ts";

export type { IconAssets } from "./asset-loading.ts";
export type { Benchmark } from "./benchmark.ts";

const STATS_CAPACITY = 1 << 16;

// How a frame read back is drawn: its normal colours, or the class of each pixel
// (see webgpu's shaders/include/frame.wgsl); with or without the map texture.
export interface Capture {
  classes?: boolean;
  textured?: boolean;
}

interface PendingCapture {
  options: Capture;
  resolve: (image: PixelImage) => void;
  reject: (error: unknown) => void;
}

const CLASS_SKY: Colour = { r: 0, g: 0, b: 0, a: 1 }; // class 0 in class mode

export interface ModelReport {
  /** Keys from here on are feature definitions' (key - featureKeyBase), below it units'. */
  featureKeyBase: number;
  loader: LoaderStats;
  gpu: ModelStats;
  definitionsSeen: number; // definitions with a unit seen so far
  pieces: PoseStats;
  paletteBytes: number; // the piece transforms on the GPU
}

export class Viewer {
  readonly camera = new OrbitCamera();
  readonly frameTimes = new FrameStats(STATS_CAPACITY); // between animation frames
  readonly cpuTimes = new FrameStats(STATS_CAPACITY); // inside the frame callback
  framesDrawn = 0;
  private qualitySet: Quality = preset(DEFAULT_PRESET);
  private clearColour: Colour = SKY_COLOUR; // what nothing drawn shows (setSky)
  private readonly builder: FrameBuilder;
  private readonly loading: AssetLoading;
  private readonly assets: AssetChannel;
  private readonly backend: Backend;
  private readonly canvas: HTMLCanvasElement;
  private readonly reader: InterfaceReader;
  private readonly input: CameraInput;
  private readonly size: ViewSize = { width: 1, height: 1, pixelRatio: 1, screenSide: 0 };
  private readonly rest = new DrawRest();
  private readonly backlog = new Backlog();
  private readonly cameraWatch = new CameraWatch();
  private readonly wholeMap = new WholeMap();
  private readonly listening = new AbortController();
  private publishSeen = -1;
  private lastNow = 0;
  private heldMs = 0; // that the next frame has waited for the graphics
  private lastDrawn = false; // the last animation frame was drawn, not left out
  private running = false;
  private capture: PendingCapture | null = null;
  private lostReport: ((lost: Lost) => void) | null = null;
  private scale: RenderScale | null = null; // null: the screen's own pixel ratio

  // makeBackend: the backend for the builder's frame (webgpu's webGpuBackend).
  constructor(canvas: HTMLCanvasElement, reader: InterfaceReader, makeBackend: BackendFactory) {
    this.canvas = canvas;
    this.reader = reader;
    this.builder = new FrameBuilder(reader);
    this.assets = new AssetChannel(reader);
    const grid = reader.viewGrid();
    this.backend = makeBackend(this.builder.frame, {
      features: reader.featureCapacity > 0,
      gridCells: grid.width * grid.height,
    });
    this.loading = new AssetLoading(this.builder, {
      models: this.backend.models,
      levels: this.backend.levels ?? null,
      setIconCell: (cell, pixels) => this.backend.setIconCell(cell, pixels),
      setPlateAtlas: (atlas) => this.backend.setPlateAtlas(atlas),
      setCraterAtlas: (colour, normals) => this.backend.setCraterAtlas(colour, normals),
    });
    this.builder.listener = this.loading;
    this.units = new UnitsView(this.builder.mirror, this.builder.clock);
    this.sight = new SightView(this.builder.view, this.builder.teamView);
    this.features = new FeaturesView(this.builder.liveFeatures, this.builder.features);
    this.input = new CameraInput(this.camera);
    this.input.bounds = this.mapSize();
    this.input.attach(canvas, window);
    this.rest.listen(window, this.listening.signal);
    this.setQuality(this.qualitySet);
    this.fitMap();
  }

  /** For a paused picture that changes with the camera alone, beside work that needs the processor:
   * it is drawn when the camera moves and hardly else (draw-rest.ts). */
  calm(): void {
    this.rest.calm(performance.now());
  }

  /** Draws a paused picture again: a page showed something else in it (shapes, the minimap's place). */
  redraw(): void {
    this.rest.stir(performance.now());
    this.rest.want();
  }

  /** What the backend's device supports (BC textures, texture size, timestamps, samples). */
  get caps() {
    return this.backend.caps;
  }

  /** Called once if the GPU device (or context) is lost: the viewer stops drawing. */
  get onLost(): ((lost: Lost) => void) | null {
    return this.lostReport;
  }
  set onLost(report: ((lost: Lost) => void) | null) {
    this.lostReport = report;
    this.backend.onLost =
      report &&
      ((lost) => {
        this.stop();
        report(lost);
      });
  }

  // The state the pages read (viewer-state.ts), read only.
  /** The live units of the latest simulation frame read. */
  readonly units: UnitsView;
  /** The shown ally team's sight. */
  readonly sight: SightView;
  /** The live features. */
  readonly features: FeaturesView;

  /** What the last frame drew. */
  get drawn(): Drawn {
    return drawnBy(this.builder.units, this.builder.featureBatches, this.builder.frame.terrainLod);
  }

  /** The map's record (name, size, water, ...). */
  get map(): MapInfoRecord {
    return this.builder.map;
  }

  /** The playback state as the engine side last published it. */
  get playback(): Readonly<PlaybackState> {
    return this.builder.playback;
  }

  get unitDefs(): readonly UnitDefInfo[] {
    return this.builder.unitDefs;
  }

  get teams(): readonly TeamInfo[] {
    return this.builder.teams;
  }

  /** Each ally team in one colour (its first team's), in the picture and in `teams`; or not. */
  setOneColourPerAllyTeam(on: boolean): void {
    this.builder.setOneColourPerAllyTeam(on);
  }

  /** Told the events of every frame read and their seek epoch (for sound). */
  set onEvents(listener: ((events: EventCopy, epoch: number) => void) | null) {
    this.builder.onEvents = listener;
  }

  /** The sound item table; null while it is being written (or never read). */
  soundItems(): SoundItemInfo[] | null {
    return this.reader.readSoundItems();
  }

  get weaponDefs(): readonly WeaponDefInfo[] {
    return this.builder.weaponDefs;
  }

  get featureDefs(): readonly FeatureDefInfo[] {
    return this.builder.featureDefs;
  }

  /** The reads of new simulation frames, by phase (benchmarks reset it). */
  get readProfile(): ReadProfile {
    return this.builder.readProfile;
  }

  get simFramesSeen(): number {
    return this.builder.simFramesSeen;
  }

  /** Icon images in the atlas. */
  get iconCells(): number {
    return this.builder.icons.loaded;
  }

  /** Where the live projectiles whose weapon names a model are at simulation time `time`. */
  liveModelShots(time: number): number[][] {
    const { weapons } = this.builder.projectileModels;
    return livePositions(this.builder.projectiles, time, (w) => weapons.model(w) >= 0);
  }

  /** Where the live projectiles are at simulation time `time` (frames). */
  liveShots(time: number): number[][] {
    return livePositions(this.builder.projectiles, time);
  }

  /** The index (among the live units) of the unit with the most pieces that just moved, or -1. */
  liveliestUnit(): number {
    return this.builder.poses.liveliest(this.builder.mirror);
  }

  get iconsFailed(): number {
    return this.loading.iconsFailed;
  }

  // Switches of what is drawn.
  get showShots(): boolean {
    return this.builder.showShots;
  }
  set showShots(on: boolean) {
    this.builder.showShots = on;
  }
  get showBuilds(): boolean {
    return this.builder.showBuilds;
  }
  set showBuilds(on: boolean) {
    this.builder.showBuilds = on;
  }
  /** Off: the selected units' orders are not drawn. */
  get showOrders(): boolean {
    return this.builder.showOrders;
  }
  set showOrders(on: boolean) {
    this.builder.showOrders = on;
  }
  /** Off: no units are drawn (the ground and features alone). */
  get showUnits(): boolean {
    return this.builder.showUnits;
  }
  set showUnits(on: boolean) {
    this.builder.showUnits = on;
  }
  // Whether features are drawn.
  get showFeatures(): boolean {
    return this.builder.showFeatures;
  }
  set showFeatures(on: boolean) {
    this.builder.showFeatures = on;
  }
  // How far from the camera features are drawn (world units; the engine's FeatureDrawDistance).
  get featureDistance(): number {
    return this.builder.featureDistance;
  }
  set featureDistance(distance: number) {
    this.builder.featureDistance = distance;
  }
  // Whether far units are drawn as their icons (once loaded) or as markers.
  get showIcons(): boolean {
    return this.builder.units.showIcons;
  }
  set showIcons(on: boolean) {
    this.builder.units.showIcons = on;
  }
  // Whether scorch marks are drawn (the quality preset sets it too).
  get showCraters(): boolean {
    return this.builder.frame.showCraters;
  }
  set showCraters(on: boolean) {
    this.builder.frame.showCraters = on;
  }
  // Whether the map beyond its edges is drawn (map-surroundings.ts decides it per map).
  get showMapEdge(): boolean {
    return this.builder.frame.mapEdge;
  }
  set showMapEdge(on: boolean) {
    this.builder.frame.mapEdge = on;
  }
  // Whether health bars are drawn above damaged units in close views.
  get showBars(): boolean {
    return this.builder.units.showBars;
  }
  set showBars(on: boolean) {
    this.builder.units.showBars = on;
  }
  /** Off: models are drawn in their rest pose, ignoring their pieces. */
  get showPieces(): boolean {
    return this.builder.poses.enabled;
  }
  set showPieces(on: boolean) {
    this.builder.poses.enabled = on;
  }
  /** The icon rule's numbers: icon scale, and the distances the icons fade in between. */
  get iconRule(): Readonly<IconRule> {
    return this.builder.iconRule;
  }
  set iconRule(rule: Readonly<IconRule>) {
    Object.assign(this.builder.iconRule, rule);
  }
  /** The bars above units: the scale of the whole bar and the factor of its height alone. */
  get bars(): { scale: number; height: number } {
    return { scale: this.builder.barScale, height: this.builder.barHeight };
  }
  set bars({ scale, height }: { scale: number; height: number }) {
    this.builder.barScale = scale;
    this.builder.barHeight = height;
  }
  /** How opaque the selection rings are (0..1). */
  get selectionAlpha(): number {
    return this.builder.selectionAlpha;
  }
  set selectionAlpha(alpha: number) {
    this.builder.selectionAlpha = alpha;
  }
  /** How strongly the fog darkens the ground, as a factor of the default (1). */
  get fogStrength(): number {
    return this.builder.fogStrength;
  }
  set fogStrength(strength: number) {
    this.builder.fogStrength = strength;
  }
  get markerPixels(): number {
    return this.builder.markerPixels;
  }
  set markerPixels(pixels: number) {
    this.builder.markerPixels = pixels;
  }

  /** The quality settings drawn with (a copy; see setQuality). */
  get quality(): Quality {
    return { ...this.qualitySet, effects: { ...this.qualitySet.effects } };
  }

  /** The map's own water terms, over the interface's water record (water-look.ts). */
  setWaterLook(own: Partial<WaterLook>): void {
    this.builder.setWaterLook(own);
  }

  /** Draws with these quality settings from the next frame on (quality.ts). */
  setQuality(quality: Quality): void {
    this.qualitySet = { ...quality, effects: { ...quality.effects } };
    this.builder.setQuality(this.qualitySet);
    this.backend.setQuality(this.qualitySet);
    this.loading.setNormalMaps(this.qualitySet.effects.normalMaps);
  }

  /**
   * The minimap's unit dots written again at most `perSecond` times a second
   * (0, the default: every frame), for slow devices; its camera outline
   * follows every frame.
   */
  setMinimapRate(perSecond: number): void {
    this.builder.minimap.dotsInterval = dotsInterval(perSecond);
  }

  /**
   * Draws the canvas at this render scale (render-scale.ts) from the
   * next frame on, fed with the frame times; null (the default, for pages that
   * measure or compare pictures): at the screen's own pixel ratio.
   */
  setRenderScale(scale: RenderScale | null): void {
    this.scale = scale;
  }

  get renderScale(): RenderScale | null {
    return this.scale;
  }

  /** Canvas pixels per CSS pixel: what pick() and screenPoint() take and give over CSS pixels. */
  get pixelRatio(): number {
    return this.scale ? this.scale.ratio : devicePixelRatio;
  }

  get canvasWidth(): number {
    return this.canvas.width;
  }

  get canvasHeight(): number {
    return this.canvas.height;
  }

  start(): void {
    this.running = true;
    requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
  }

  /** Stops the loop and frees the backend's GPU resources and the camera's listeners. */
  dispose(): void {
    this.stop();
    this.input.detach();
    this.listening.abort();
    this.loading.dispose();
    this.backend.dispose();
  }

  // The canvas's width for its height as laid out (its drawing size before it is laid out).
  private aspect(): number {
    const { clientWidth, clientHeight, width, height } = this.canvas;
    return clientWidth > 0 && clientHeight > 0 ? clientWidth / clientHeight : width / height;
  }

  // Looks at the whole map.
  fitMap(): void {
    this.wholeMap.fit(this.camera, this.mapSize(), this.aspect());
    this.input.changed = true;
  }

  /** Whether the camera shows the whole map, as fitMap left it. */
  get showsWholeMap(): boolean {
    return this.wholeMap.shownBy(this.camera);
  }

  // Looks at the area the units are in (the whole map if there are none).
  fitUnits(): void {
    const { mirror } = this.builder;
    if (mirror.count === 0) {
      this.fitMap();
      return;
    }
    let [minX, minZ, maxX, maxZ, sumY] = [Infinity, Infinity, -Infinity, -Infinity, 0];
    for (let i = 0; i < mirror.count; i++) {
      const at = mirror.ids[i] * 4;
      minX = Math.min(minX, mirror.current[at]);
      maxX = Math.max(maxX, mirror.current[at]);
      minZ = Math.min(minZ, mirror.current[at + 2]);
      maxZ = Math.max(maxZ, mirror.current[at + 2]);
      sumY += mirror.current[at + 1];
    }
    this.camera.fit(minX, minZ, maxX, maxZ, sumY / mirror.count, this.aspect());
    this.input.changed = true;
  }

  // Looks at a square of `half` world units around (x, y, z).
  focus(x: number, y: number, z: number, half: number): void {
    this.camera.fit(x - half, z - half, x + half, z + half, y, this.aspect());
    this.input.changed = true;
  }

  // Where a world point is on the canvas as last drawn: pixels from the top
  // left, and the depth in clip space.
  screenPoint(x: number, y: number, z: number): { x: number; y: number; depth: number } | null {
    return this.builder.screenPoint(x, y, z, this.canvas.width, this.canvas.height);
  }

  // Whether the device takes BC1 textures as they are (else decode them first).
  get supportsBc(): boolean {
    return this.backend.caps.bc;
  }

  /** Brings the ground's textures to the GPU ahead of setGround, without a long stop. */
  async prepareGround(ground: GroundTextures): Promise<void> {
    await this.backend.prepareGround?.(ground);
  }

  // The ground's textures beyond the minimap (null: the minimap alone).
  setGround(ground: GroundTextures | null): void {
    this.backend.setGround(ground);
  }

  /** The map's ground textures and light as the interface names them (null when the block has none). */
  groundRecord(): GroundRecord | null {
    return this.reader.ground();
  }

  /** Whether the ground's textures are drawn (off: the minimap alone). */
  get showGround(): boolean {
    return this.backend.showGround;
  }

  set showGround(on: boolean) {
    this.backend.showGround = on;
  }

  /** The largest 2D texture side the device takes. */
  get maxTextureSize(): number {
    return this.backend.caps.maxTextureSize;
  }

  /** An estimate of the GPU memory the larger resources take (read only; gpu-memory.ts). */
  get gpuMemory(): GpuMemory {
    const stats = this.backend.modelStats;
    return gpuMemory({
      modelBytes: stats.modelBytes,
      modelTextureBytes: stats.textureBytes,
      groundBytes: this.backend.groundBytes,
      paletteBytes: this.backend.paletteBytes,
      frameBufferBytes: this.backend.frameBufferBytes,
      canvas: { width: this.canvas.width, height: this.canvas.height, samples: this.caps.samples },
    });
  }

  /** Bytes the ground's textures take on the GPU. */
  get groundBytes(): number {
    return this.backend.groundBytes;
  }

  setMapTexture(texture: TextureData): void {
    this.backend.setMapTexture(texture);
    this.builder.setMapTone(texture);
    this.builder.uniforms.setTextured(true);
  }

  /**
   * The sky and horizon colour the map sets (its atmosphere fog colour, 0..1 per channel), or
   * null for the default dark: the map beyond the edges fades into it and nothing drawn is
   * this colour.
   */
  setSky(colour: readonly [number, number, number] | null): void {
    this.builder.uniforms.setSky(colour);
    this.clearColour = colour ? { r: colour[0], g: colour[1], b: colour[2], a: 1 } : SKY_COLOUR;
    this.builder.frame.clear = this.clearColour;
  }

  setLighting(lighting: Lighting): void {
    this.builder.uniforms.setLighting(lighting);
  }

  // From now on, loads the model of every unit definition that has units (and
  // of every feature definition that has features), with these readers, and
  // draws those units and features as their models.
  // With normals, each model's normal map is loaded too once the quality has the normalMaps effect.
  // `loadBytesPerFrame`: bytes of files let in per drawn frame (0: no limit); `limits`: files
  // fetched at a time (one for the engine's asset channel).
  enableModels(
    assets: ModelAssets,
    {
      normals = false,
      loadBytesPerFrame = DEFAULT_LOAD_BYTES_PER_FRAME,
      ...limits
    }: { normals?: boolean; loadBytesPerFrame?: number } & LoaderLimits = {},
  ): void {
    this.loading.enableModels(assets, normals, { bytesPerFrame: loadBytesPerFrame, ...limits });
  }

  /** Asks again for files (models, textures, icons, atlases) that could not be read: now and then, and when the connection is back. */
  retryLost(): void {
    this.loading.retryLost();
  }

  /** Draws units at the levels of detail their models have in `assets`, before or after enableModels. */
  enableLevels(assets: LevelAssets): void {
    this.loading.enableLevels(assets);
  }

  /** Resolves once the GPU has drawn the frames so far. */
  gpuDone(): Promise<void> {
    return this.backend.idle();
  }

  /** Resolves once a drawn frame lacks no level of detail of a model. */
  levelsSettled(): Promise<void> {
    return this.loading.levelsSettled();
  }

  /** What was loaded of the models' levels of detail (null: there are none). */
  get levelStats(): LevelStats | null {
    return this.loading.levelStats;
  }

  // Draws far units as their icons, read through `assets` as units of each
  // definition appear.
  enableIcons(assets: IconAssets): void {
    this.loading.enableIcons(assets);
  }

  // Draws scorch marks where explosions hit the ground, once BAR's decal atlas
  // is read through `assets`. Resolves when it is (or failed).
  enableCraters(assets: CraterAssets): Promise<void> {
    return this.loading.enableCraters(assets);
  }

  /** Draws the dark ground around buildings, once BAR's atlas of it is read through `assets`. */
  enableGroundPlates(assets: CraterAssets, table: PlateTable): Promise<void> {
    return this.loading.enableGroundPlates(assets, table);
  }

  /** Draws the dark ground under wrecks and rocks (wreck-plates.ts). */
  enableWreckPlates(table: WreckTable): void {
    this.builder.setWreckPlates(table);
  }

  /** Draws the foam behind ships, hovercraft and wading units (wakes.ts). */
  enableWakes(table: WakeTable): void {
    this.builder.setWakes(table);
  }

  /** Asks `source` after each jump in time where units were before it: the foam behind them is laid from that. */
  followUnitsBefore(source: () => readonly UnitsAt[]): void {
    this.builder.setUnitsBefore(source);
  }

  /** Draws each weapon's shots with the effect BAR gives it (weapon-looks.ts). */
  enableWeaponEffects(table: WeaponTable): void {
    this.builder.setWeaponTable(table);
  }

  /** Draws the jet flames of aircraft (jets.ts). */
  enableJets(table: JetTable): void {
    this.builder.setJets(table);
  }

  /** Draws the glowing orbs in reactors, junos and shield generators (orbs.ts). */
  enableOrbs(table: OrbTable): void {
    this.builder.setOrbs(table);
  }

  // Whether every icon image asked for so far is loaded (or failed).
  async iconsSettled(): Promise<void> {
    await this.loading.iconsSettled();
  }

  // Whether every model asked for so far is loaded (or failed).
  async modelsSettled(): Promise<void> {
    await this.loading.modelsSettled();
  }

  get models(): ModelReport | null {
    const loader = this.loading.loaderStats;
    if (!loader) return null;
    return {
      featureKeyBase: this.builder.featureBatches.keyBase,
      loader,
      gpu: this.backend.modelStats,
      definitionsSeen: this.loading.definitionsSeen,
      pieces: this.builder.poses.stats,
      paletteBytes: this.backend.paletteBytes,
    };
  }

  /** The map's size in elmos (x, z). */
  mapSize(): { width: number; height: number } {
    const s = this.reader.squareSize;
    return {
      width: (this.reader.heightmapWidth - 1) * s,
      height: (this.reader.heightmapHeight - 1) * s,
    };
  }

  /** The view-projection matrix of the last frame drawn (column-major, depth 0..1). */
  get viewProjection(): Float32Array {
    return this.builder.lod.viewProjection;
  }

  /**
   * Shows the minimap in this rectangle of the canvas (CSS pixels from
   * its top left), drawn every frame with the rest; null hides it.
   */
  setMinimapPlace(place: MinimapPlace | null): void {
    this.builder.minimap.place = place && { ...place };
  }

  /** Where the minimap is drawn, for what is drawn over the picture; null: nowhere. */
  get minimapPlace(): MinimapPlace | null {
    return this.builder.minimap.place;
  }

  /** Frames drawn with the minimap shown so far. */
  get minimapFrames(): number {
    return this.builder.minimap.frames;
  }

  /** Changes of what the fog shows so far (a new grid, or a step of its blend). */
  get fogChanges(): number {
    return this.builder.fog.changes;
  }

  /** (checks) Holds the fog's blend between the last two grids at t (0..1); null: the clock. */
  holdFog(t: number | null): void {
    this.builder.fog.held = t;
  }

  /** Whether the left mouse button pans (else it is the page's, for selecting). */
  set leftButtonPans(on: boolean) {
    this.input.leftPans = on;
  }

  /** Whether a right drag rotates the camera (else the right button is the page's, for orders). */
  set rightButtonRotates(on: boolean) {
    this.input.rightRotates = on;
  }

  /** Lets go of the camera's drag in progress, for a press a page feature took. */
  releaseCameraDrag(): void {
    this.input.releaseDrag();
  }

  /** Zooms the camera as a wheel turn of deltaY does; returns the factor it zoomed by. */
  wheelZoom(deltaY: number): number {
    return this.input.wheelZoom(deltaY);
  }

  /** Undoes a wheel zoom by `factor` (a panel took the turn). */
  unzoom(factor: number): void {
    this.input.unzoom(factor);
  }

  /** The keys that move the camera (CAMERA_KEYS by default). */
  get cameraKeys(): CameraKeys {
    return this.input.keys;
  }

  set cameraKeys(keys: CameraKeys) {
    this.input.keys = keys;
  }

  /** Whether the pointer at the canvas's edges scrolls the camera (off by default). */
  get edgeScroll(): boolean {
    return this.input.edgeScroll;
  }

  set edgeScroll(on: boolean) {
    this.input.edgeScroll = on;
  }

  /** Tells whether a panel of the page's lies at a point of the canvas (CSS pixels): over one, only
   * the outermost pixels scroll. */
  set edgePanels(overPanel: (at: [number, number]) => boolean) {
    this.input.overPanel = overPanel;
  }

  /** How the player has set the camera: speeds, reverse scrolling, inverted tilt, the edge. */
  get cameraSettings(): CameraSettings {
    return this.input.settings;
  }

  set cameraSettings(settings: CameraSettings) {
    this.input.settings = settings;
  }

  /** Marks the camera as moved by the page (published to the engine side, features redrawn). */
  cameraMoved(): void {
    this.input.changed = true;
  }

  /** The selected units (ids), as set; units that are gone are dropped. */
  get selection(): number[] {
    return this.builder.selection.live(this.builder.mirror);
  }

  /** Selects these units (their rings are drawn under them). */
  setSelection(ids: readonly number[]): void {
    this.builder.selection.set(ids);
  }

  /** The unit definitions that are factories: a click on a unit being built inside one picks the unit. */
  setFactories(defs: Iterable<number>): void {
    this.builder.setFactories(defs);
  }

  /** The unit definitions that have no health, build or EMP bar in an enemy's view (none by default). */
  setHidingDamage(defs: Iterable<number>): void {
    this.builder.setHidingDamage(defs);
  }

  /** Draws these range rings (replacing the last), each round its unit or its place. */
  setRangeRings(rings: readonly RangeRing[]): void {
    this.builder.frame.ranges.set(rings);
  }

  /** Draws these units paralysed or cloaked, and no others (until the next report). */
  setUnitStates(states: readonly UnitState[]): void {
    this.builder.unitStates.set(states);
  }

  /** Draws these bars over their units, and no others (until the next report). */
  setUnitBars(bars: readonly UnitBar[]): void {
    this.builder.unitBars.set(bars);
  }

  /** Draws these bars over their wrecks, and no others (until the next report). */
  setWreckBars(bars: readonly WreckBar[]): void {
    this.builder.wreckBars.set(bars);
  }

  /** Draws these marks over their units, and no others (until the next report). */
  setUnitMarks(marks: readonly UnitMark[]): void {
    this.builder.frame.marks.set(marks);
    this.loading.askForMarks(marks);
  }

  /** Draws these buildings as translucent models (replacing the last); their models are loaded as needed. */
  setGhosts(ghosts: readonly Ghost[]): void {
    this.builder.frame.ghosts.set(ghosts);
    this.loading.askForDefs(this.builder.frame.ghosts.defs);
  }

  /** Draws these shapes on the minimap (replacing the last): coverage, boxes, pings. */
  setMinimapShapes(shapes: readonly MinimapShape[]): void {
    this.builder.frame.shapes.set(shapes);
  }

  /** Tints the ground and the minimap by sight and radar cover (off by default). */
  set coverageView(on: boolean) {
    this.builder.coverageView = on;
  }

  /** The unit drawn at canvas pixel (x, y) in the last frame (nearest the camera), or -1. */
  pick(x: number, y: number): number {
    return this.builder.pick(x, y);
  }

  /** The feature drawn at canvas pixel (x, y) in the last frame (nearest the camera), or -1. */
  pickFeature(x: number, y: number): number {
    return this.builder.pickFeature(x, y);
  }

  /** The middle of a unit in the last frame, or null for one that is not there or not seen. */
  unitPlace(id: number): [number, number, number] | null {
    return this.builder.unitPlace(id);
  }

  /** The units drawn in the last frame with their middle in the canvas box (pixels). */
  pickBox(box: readonly [number, number, number, number]): number[] {
    return this.builder.pickBox(box);
  }

  // Asks the engine side for an ally team's view (-1: the full view).
  requestView(allyTeam: number): void {
    this.reader.writeViewRequest(allyTeam);
  }

  /** The ally team whose view is drawn, -1: the full view. */
  get viewAllyTeam(): number {
    return this.builder.teamView.allyTeam;
  }

  /** The teams' resources and status now (null while being written). */
  teamStates(): TeamStates | null {
    return this.reader.readTeamStates();
  }

  /** The teams' running statistics (the engine's TeamStatistics), or null while being written. */
  teamStatistics(): TeamStatistics | null {
    return this.reader.readTeamStatistics();
  }

  /** The game events from index `from` of the log on, or null while it is being written. */
  gameEvents(from: number): GameEventLog | null {
    return this.reader.readGameEvents(from);
  }

  /** The players (null while being written). */
  players(): PlayerInfo[] | null {
    return this.reader.readPlayers();
  }

  /**
   * Asks for a unit's details (-1 or 0xffffffff: none). The
   * renderer asks for the selected units' details itself (OrderBook); this
   * is for pages that ask without a selection.
   */
  requestDetails(unitId: number): number {
    return this.builder.details.ask(unitId >>> 0);
  }

  /** The latest details answer. */
  details(): UnitDetails | null {
    return this.builder.details.answer();
  }

  // Asks the engine side for a playback speed and pause state.
  setPlayback(playback: Playback): void {
    this.reader.writePlayback(playback);
    this.rest.stir(performance.now());
  }

  // The sequence of the last playback request (this.playback.requestSequence
  // reaches it once the engine side applied it).
  get playbackWritten(): number {
    return this.reader.playbackWritten;
  }

  get textured(): boolean {
    return this.builder.uniforms.textured;
  }

  get shotStats(): ShotStats {
    return this.builder.shotStats;
  }

  /** (checks) Lays the trails through earlier dumps first (FrameBuilder.layTrailsThrough). */
  layTrailsThrough(earlier: readonly InterfaceReader[]): void {
    this.builder.layTrailsThrough(earlier);
  }

  resetShotPeaks(): void {
    this.builder.resetShotPeaks();
  }

  /** (checks) The effects drawn that show at simulation time `time`, and how many show twice. */
  effectCensus(time: number = this.drawnFrame()): { live: number; twice: number } {
    return effectCensus(this.builder.frame.effects, time);
  }

  /** The seek epoch of the latest frame read, and how many epochs began. */
  get epoch(): { epoch: number; restarts: number } {
    return { epoch: this.builder.epoch, restarts: this.builder.restarts };
  }

  // The simulation time drawn now, in frames (between the last two frames read).
  drawnFrame(now: number = performance.now()): number {
    return this.builder.clock.at(now);
  }

  // The bytes of a file in the engine's archives, through the interface.
  fetchAsset(path: string): Promise<Uint8Array> {
    return this.assets.fetch(path);
  }

  // The bytes of a file in the engine's archives, or null if there is none.
  findAsset(path: string): Promise<Uint8Array | null> {
    return this.assets.find(path);
  }

  // The terrain's height at (x, z) (nearest heightmap vertex, as it is now).
  groundHeight(x: number, z: number): number {
    return heightAt(this.builder.heightmap, x, z);
  }

  /** The ground point [x, y, z] seen at CSS pixel `at` of a view of `viewport`'s size: where the
   * pointer's ray first meets the terrain (ground-hit.ts), or null off the map. */
  groundAt(at: [number, number], viewport: Viewport): [number, number, number] | null {
    const terrain = heightmapTerrain(
      this.builder.heightmap,
      this.map.minHeight,
      this.map.maxHeight,
    );
    return groundHit(viewRay(this.camera, at, viewport), terrain);
  }

  // The height a camera looks at over (x, z): the ground, or the water's surface over it.
  surfaceHeight(x: number, z: number): number {
    return aimHeight(this.groundHeight(x, z), this.map.hasWater);
  }

  // The same, the ground's height between the heightmap's vertices as it is drawn: the camera's
  // target stays on it each frame (smooth while panning; above the ground when close).
  private readonly aimed = (x: number, z: number): number => {
    const { heightmap } = this.builder;
    if (heightmap.width < 2 || heightmap.height < 2) return this.camera.target[1] as number; // no map yet
    const s = heightmap.squareSize;
    return aimHeight(interpolatedHeight(heightmap, x / s, z / s), this.map.hasWater);
  };

  // Whether units of this definition are drawn as its model.
  hasModel(def: number): boolean {
    return this.builder.shapes.hasModel[def] === 1;
  }

  // The model of a feature definition, as modelBounds; null if it has none on the GPU.
  featureBounds(
    def: number,
  ): { centreY: number; radius: number; bottom: number; top: number } | null {
    const shapes = this.builder.featureShapes;
    return shapes.hasModel[def] === 1 ? boundsOf(shapes, def) : null;
  }

  // The model of a unit definition, model space: its centre's height, its
  // radius and its lowest and highest point; null if it has none on the GPU.
  modelBounds(
    def: number,
  ): { centreY: number; radius: number; bottom: number; top: number } | null {
    return this.hasModel(def) ? boundsOf(this.builder.shapes, def) : null;
  }

  // The canvas as drawn by the next frame, read back from its texture.
  // Rejects if reading back fails.
  readCanvas(options: Capture = {}): Promise<PixelImage> {
    return new Promise((resolve, reject) => {
      this.capture = { options, resolve, reject };
    });
  }

  // Frame times without vsync (benchmark.ts); the loop pauses meanwhile.
  // `beforeFrame` runs before each frame, outside the times (a FramePulse).
  async benchmark(frames: number, beforeFrame: () => void = () => {}): Promise<Benchmark> {
    const wasRunning = this.running;
    this.running = false;
    try {
      const benched = { prepare: (now: number) => this.prepare(now), profile: this.readProfile };
      return await benchmark(benched, this.backend, frames, beforeFrame);
    } finally {
      if (wasRunning) this.start();
    }
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    const started = performance.now();
    const interval = this.lastNow > 0 ? now - this.lastNow : 0;
    this.lastNow = now;
    this.input.update(interval / 1000);
    if (this.resize() || this.changed()) this.rest.stir(now);
    if (this.backlog.full(now)) this.heldMs += interval;
    else this.drawDue(now, interval + this.heldMs, started);
    requestAnimationFrame(this.tick);
  };

  private drawDue(now: number, interval: number, started: number): void {
    this.heldMs = 0;
    if (this.rest.due(now, this.playback.paused)) this.draw(now, interval, started);
    else this.lastDrawn = false;
  }

  // Whether there is something new to draw that no input told of: the camera moved, a simulation
  // frame came (a seek), a picture is asked for, models are loading (each frame takes a share) or the
  // last frame left something out.
  private changed(): boolean {
    const { publishCount } = this.reader;
    const published = publishCount !== this.publishSeen;
    this.publishSeen = publishCount;
    const moved = this.cameraWatch.moved(this.camera);
    const unfinished = this.rest.dueForLeftOut(this.backend.unfinished);
    return moved || published || unfinished || this.capture !== null || this.loading.busy;
  }

  private draw(now: number, interval: number, started: number): void {
    if (this.lastDrawn && interval > 0) {
      this.frameTimes.add(interval);
      this.scale?.frame(now, interval);
    }
    this.lastDrawn = true;
    const capture = this.capture;
    this.capture = null;
    if (capture) this.drawCapture(capture, now);
    else this.backend.render(this.prepare(now));
    if (this.backend.tellsDone) this.backlog.sent(started, this.backend.idle());
    this.framesDrawn++;
    this.loading.frameDrawn();
    this.cpuTimes.add(performance.now() - started);
  }

  // Builds this frame, publishes the camera if it moved and uploads the frame.
  private prepare(now: number): Frame {
    const { size } = this;
    size.width = this.canvas.width;
    size.height = this.canvas.height;
    size.pixelRatio = this.pixelRatio;
    size.screenSide = screenSide();
    this.camera.settle(this.aimed);
    const frame = this.builder.build(now, this.camera, size);
    if (this.input.changed) {
      this.reader.writeCamera({
        position: this.camera.eye,
        target: this.camera.target,
        fovY: this.camera.fovY,
      });
      this.input.changed = false;
    }
    this.backend.upload(frame);
    return frame;
  }

  // Draws this frame as the capture asks and reads it back.
  private drawCapture({ options, resolve, reject }: PendingCapture, now: number): void {
    const { frame } = this.builder;
    const u = frame.uniforms;
    const textured = u.textured;
    u.setMode(options.classes ? Mode.Classes : Mode.Colour);
    if (options.textured !== undefined) u.setTextured(options.textured && textured);
    if (options.classes) frame.clear = CLASS_SKY;
    const readback = this.backend.readback(this.prepare(now));
    frame.clear = this.clearColour;
    u.setMode(Mode.Colour);
    u.setTextured(textured);
    readback.then(resolve, reject);
  }

  // Whether the size changed: that empties the canvas. A whole map stays whole.
  private resize(): boolean {
    const { width: oldWidth, height: oldHeight } = this.canvas;
    const ratio = this.pixelRatio;
    const width = Math.max(1, Math.round(this.canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * ratio));
    this.backend.resize(width, height);
    const changed = this.canvas.width !== oldWidth || this.canvas.height !== oldHeight;
    if (changed && this.showsWholeMap) this.fitMap();
    return changed;
  }

  /** Samples per pixel drawn (4: multisampled). */
  get samples(): number {
    return this.backend.caps.samples;
  }
}

function boundsOf(s: DefShapes, def: number) {
  return {
    centreY: s.centreY[def] as number,
    radius: s.radius[def] as number,
    bottom: s.bottom[def] as number,
    top: s.top[def] as number,
  };
}

// The screen's long side in CSS pixels (0 where there is no screen, as in a worker).
function screenSide(): number {
  const screen = globalThis.screen;
  return screen ? Math.max(screen.width, screen.height) : 0;
}
