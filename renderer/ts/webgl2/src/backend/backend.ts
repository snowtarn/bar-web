// The WebGL2 backend (the WebGPU backend's counterpart): everything the WebGPU
// backend draws, in its order (webgpu's passes/frame-passes.ts draw): the ground
// with its textures and the fog of war, features, selection rings, shadow shapes,
// unit models, boxes and markers, water, shots and effects, nano streams, order
// lines, icons, health bars, and the minimap last; class mode in every program.
// Multisampling through a multisampled framebuffer resolved by a blit; GPU time
// through EXT_disjoint_timer_query_webgl2 where offered.
import {
  type Backend,
  type BackendCaps,
  type DrawTarget,
  type Frame,
  type FrameTimer,
  type GroundTextures,
  INSTANCE_FLOATS,
  type LevelSink,
  type Lost,
  Mode,
  type ModelStats,
  type PixelImage,
  type Quality,
  TableVersions,
  type TextureData,
  UNIFORM_FLOATS,
} from "../../../scene/dist/index.js";
import { BeamsGl } from "../passes/beams.ts";
import { CloudsGl } from "../passes/clouds.ts";
import { CratersGl } from "../passes/craters.ts";
import { DiscsGl } from "../passes/discs.ts";
import { FiresGl } from "../passes/fires.ts";
import { FogGl } from "../passes/fog.ts";
import { GroundGl } from "../passes/ground.ts";
import { GroundContactsGl } from "../passes/ground-contacts.ts";
import { GroundPlatesGl } from "../passes/ground-plates.ts";
import { GroundShadeGl } from "../passes/ground-shade.ts";
import { JetsGl } from "../passes/jets.ts";
import { LightMapGl } from "../passes/light-map.ts";
import { MinimapGl, type MinimapInputs } from "../passes/minimap.ts";
import { type ModelInputs, ModelsGl } from "../passes/models.ts";
import { OrbsGl } from "../passes/orbs.ts";
import { OrdersGl } from "../passes/orders.ts";
import { BarsGl, IconsGl } from "../passes/overlays.ts";
import { PalettesGl } from "../passes/palette.ts";
import type { PassName } from "../passes/pass-list.ts";
import { PROGRAMS, type Programs } from "../passes/programs.ts";
import { RangeRingsGl } from "../passes/range-rings.ts";
import { RefractionGl } from "../passes/refraction.ts";
import { ShadowMapGl } from "../passes/shadow-map.ts";
import { ShapesGl } from "../passes/shapes.ts";
import { ShardsGl } from "../passes/shards.ts";
import { BuildsGl, ShotsGl } from "../passes/shots.ts";
import { SnowGl } from "../passes/snow.ts";
import { SparksGl } from "../passes/sparks.ts";
import { TerrainGl } from "../passes/terrain.ts";
import { TracksGl } from "../passes/tracks.ts";
import { WaterEffectsGl } from "../passes/water-effects.ts";
import { WreckBeamsGl } from "../passes/wreck-beams.ts";
import { WreckPlatesGl } from "../passes/wreck-plates.ts";
import { FirstDraws } from "./first-draws.ts";
import { InstanceBuffer } from "./instances.ts";
import { LookPrograms } from "./look-programs.ts";
import { BLOCK_BINDINGS } from "./program.ts";
import { GlSamplers } from "./samplers.ts";
import { TableTexture } from "./tables.ts";
import { GlFramebuffer, Multisampled, samplesFor } from "./targets.ts";
import { type GlCaps, glCaps } from "./textures.ts";
import { GlTimer, poll } from "./timer.ts";

/** Fixed when the backend is made. */
export interface GlOptions {
  /** Samples per pixel (4: multisampled; default 1). */
  samples?: number;
  /** Passes left out of every frame, to measure what each costs (passes/pass-list.ts; default none). */
  skip?: ReadonlySet<PassName>;
}

/**
 * The largest texture side the pages load: the GPU's, at most WebGPU's default
 * limit, so that both backends load the same levels of the map-wide textures
 * (at 16,384 the 8v8's ground takes 236 MB on WebGL2 against 160 MB on WebGPU).
 */
export const MAX_LOADED_SIDE = 8192;

function textureSide(gl: WebGL2RenderingContext): number {
  return Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, MAX_LOADED_SIDE);
}

/** The units' or the features' instance buffers: models and others (boxes, markers, shapes). */
class Instances {
  readonly models: InstanceBuffer;
  readonly others: InstanceBuffer;

  constructor(gl: WebGL2RenderingContext) {
    this.models = new InstanceBuffer(gl);
    this.others = new InstanceBuffer(gl);
  }

  write(batches: {
    models: Float32Array;
    modelCount: number;
    others: Float32Array;
    otherCount: number;
  }) {
    this.models.write(batches.models, batches.modelCount * INSTANCE_FLOATS);
    this.others.write(batches.others, batches.otherCount * INSTANCE_FLOATS);
  }
}

export class GlBackend implements Backend {
  readonly caps: BackendCaps;
  readonly glCaps: GlCaps;
  readonly models: ModelsGl;
  onLost: ((lost: Lost) => void) | null = null;
  private readonly gl: WebGL2RenderingContext;
  private readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  private readonly uniformBuffer: WebGLBuffer;
  private readonly samplers: GlSamplers;
  private readonly teams: TableTexture;
  private readonly palette: PalettesGl;
  private readonly terrain: TerrainGl;
  private readonly ground: GroundGl;
  private readonly fog: FogGl;
  private readonly units: Instances;
  private readonly features: Instances;
  private readonly projectileModels: InstanceBuffer;
  private readonly ghostModels: InstanceBuffer;
  private readonly unitShapes: ShapesGl;
  private readonly featureShapes: ShapesGl;
  private readonly discs: DiscsGl;
  private readonly shadowMap: ShadowMapGl;
  private readonly lightMap: LightMapGl;
  private readonly hills: GroundShadeGl;
  private readonly craters: CratersGl;
  private readonly groundPlates: GroundPlatesGl;
  private readonly wreckPlates: WreckPlatesGl;
  private readonly tracks: TracksGl;
  private readonly groundContacts: GroundContactsGl;
  private readonly jets: JetsGl;
  private readonly orbs: OrbsGl;
  private readonly sparks: SparksGl;
  private readonly waterEffects: WaterEffectsGl;
  private readonly snow: SnowGl;
  private readonly shards: ShardsGl;
  private readonly wreckBeams: WreckBeamsGl;
  private readonly ranges: RangeRingsGl;
  private readonly shots: ShotsGl;
  private readonly builds: BuildsGl;
  private readonly beams: BeamsGl;
  private readonly clouds: CloudsGl;
  private readonly fires: FiresGl;
  private readonly orders: OrdersGl;
  private readonly icons: IconsGl;
  private readonly bars: BarsGl;
  private readonly minimap: MinimapGl;
  private readonly refraction: RefractionGl;
  private readonly firstDraws: FirstDraws;
  private readonly lookPrograms: LookPrograms;
  private refracting = false;
  private readonly multisampled: Multisampled | null;
  private readonly uploaded = new TableVersions();
  private featureBuilds = -1;
  private activeTimer: GlTimer | null = null;
  // What the model and minimap draws read, kept and refreshed each frame (nothing made per frame).
  private readonly unitInputs: ModelInputs;
  private readonly featureInputs: ModelInputs;
  private readonly projectileInputs: ModelInputs;
  private readonly ghostInputs: ModelInputs;
  private readonly minimapInputs: MinimapInputs;
  private readonly skip: ReadonlySet<PassName>;
  private disposed = false;

  constructor(
    gl: WebGL2RenderingContext,
    canvas: HTMLCanvasElement | OffscreenCanvas,
    frame: Frame,
    programs: Programs,
    options: GlOptions = {},
  ) {
    this.gl = gl;
    this.canvas = canvas;
    this.skip = options.skip ?? new Set();
    this.glCaps = glCaps(gl);
    const samples = samplesFor(gl, options.samples ?? 1);
    this.caps = {
      name: "webgl2",
      bc: this.glCaps.s3tc,
      astc: this.glCaps.astc,
      etc2: this.glCaps.etc2,
      maxTextureSize: textureSide(gl),
      timestamps: gl.getExtension("EXT_disjoint_timer_query_webgl2") !== null,
      samples,
    };
    this.multisampled = samples > 1 ? new Multisampled(gl, samples) : null;
    this.uniformBuffer = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.uniformBuffer);
    gl.bufferData(gl.UNIFORM_BUFFER, UNIFORM_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.samplers = new GlSamplers(gl, this.glCaps);
    this.teams = new TableTexture(gl);
    this.palette = new PalettesGl(gl, frame.palette);
    this.terrain = new TerrainGl(gl, this.glCaps, programs, frame);
    this.ground = new GroundGl(gl, this.glCaps);
    this.fog = new FogGl(gl, programs.fogFold, frame.view.gridWidth, frame.view.gridHeight);
    this.models = new ModelsGl(gl, this.glCaps, programs);
    this.units = new Instances(gl);
    this.features = new Instances(gl);
    this.projectileModels = new InstanceBuffer(gl);
    this.ghostModels = new InstanceBuffer(gl);
    this.unitShapes = new ShapesGl(gl, programs.unitShapes, this.units.others.buffer);
    this.featureShapes = new ShapesGl(gl, programs.featureShapes, this.features.others.buffer);
    this.discs = new DiscsGl(gl, programs);
    this.shadowMap = new ShadowMapGl(gl, programs);
    this.lightMap = new LightMapGl(gl, programs.lights);
    this.hills = new GroundShadeGl(gl);
    this.craters = new CratersGl(gl, programs.craters);
    this.groundPlates = new GroundPlatesGl(gl, programs.groundPlates);
    this.wreckPlates = new WreckPlatesGl(gl, programs.wreckPlates);
    this.tracks = new TracksGl(gl, programs.tracks);
    this.groundContacts = new GroundContactsGl(gl, programs.groundContacts);
    this.jets = new JetsGl(gl, programs.jets);
    this.orbs = new OrbsGl(gl, programs.orbs);
    this.sparks = new SparksGl(gl, programs.sparks);
    this.waterEffects = new WaterEffectsGl(gl, programs.waterEffects);
    this.snow = new SnowGl(gl, programs.snow);
    this.shards = new ShardsGl(gl, programs.shards);
    this.wreckBeams = new WreckBeamsGl(gl, programs.wreckBeams);
    this.ranges = new RangeRingsGl(gl, programs.ranges);
    this.shots = new ShotsGl(gl, programs);
    this.builds = new BuildsGl(gl, programs.builds);
    this.beams = new BeamsGl(gl, programs.beams);
    this.clouds = new CloudsGl(gl, programs);
    this.fires = new FiresGl(gl, programs.fires);
    this.orders = new OrdersGl(gl, programs.orders);
    this.icons = new IconsGl(gl, programs.icons);
    this.bars = new BarsGl(gl, programs.bars);
    this.minimap = new MinimapGl(gl, programs);
    this.refraction = new RefractionGl(gl);
    this.firstDraws = new FirstDraws(gl, Object.values(programs));
    this.lookPrograms = new LookPrograms(gl, PROGRAMS, programs);
    this.unitInputs = this.modelInputs(this.units.models);
    this.featureInputs = this.modelInputs(this.features.models);
    this.projectileInputs = this.modelInputs(this.projectileModels);
    this.ghostInputs = this.modelInputs(this.ghostModels);
    this.minimapInputs = {
      mapTexture: this.terrain.mapTexture,
      heights: this.terrain.heights,
      fogField: this.fog.field,
      teams: this.teams.texture,
      samplers: this.samplers,
    };
    canvas.addEventListener("webglcontextlost", this.onContextLost);
  }

  get unfinished(): boolean {
    return this.firstDraws.waiting || this.lookPrograms.waiting;
  }

  get levels(): LevelSink {
    return this.models;
  }

  get modelStats(): ModelStats {
    return this.models.stats;
  }

  get frameBufferBytes(): number {
    const instances = [
      this.units.models,
      this.units.others,
      this.features.models,
      this.features.others,
      this.projectileModels,
      this.ghostModels,
    ];
    const passes = [
      this.discs,
      this.craters,
      this.groundPlates,
      this.wreckPlates,
      this.tracks,
      this.groundContacts,
      this.jets,
      this.orbs,
      this.sparks,
      this.waterEffects,
      this.snow,
      this.shards,
      this.wreckBeams,
      this.ranges,
      this.shots,
      this.beams,
      this.lightMap,
      this.clouds,
      this.fires,
      this.builds,
      this.icons,
      this.bars,
      this.minimap,
    ];
    return (
      instances.reduce((sum, b) => sum + b.bytes, 0) +
      passes.reduce((sum, p) => sum + p.instanceBytes, 0)
    );
  }

  get paletteBytes(): number {
    return this.palette.bytes;
  }

  get paletteUploads(): { bytes: number; calls: number } {
    return this.palette.uploads;
  }

  get groundBytes(): number {
    return this.ground.bytes;
  }

  get showGround(): boolean {
    return this.ground.enabled;
  }

  set showGround(on: boolean) {
    this.ground.enabled = on;
  }

  setMapTexture(texture: TextureData): void {
    this.terrain.setMapTexture(this.glCaps, texture);
  }

  setGround(ground: GroundTextures | null): void {
    this.ground.set(ground);
    this.terrain.groundReplaced();
  }

  setPlateAtlas(atlas: TextureData): void {
    this.groundPlates.setAtlas(this.glCaps, atlas);
  }

  setCraterAtlas(colour: TextureData, normals: TextureData): void {
    this.craters.setAtlas(this.glCaps, colour, normals);
  }

  setIconCell(cell: number, pixels: Uint8Array): void {
    this.icons.setCell(cell, pixels);
  }

  setQuality(quality: Quality): void {
    this.samplers.setQuality(quality);
    this.terrain.setQuality(quality);
    this.refracting = quality.effects.waterRefraction;
    this.lookPrograms.want((quality.look ?? 0) !== 0);
  }

  resize(width: number, height: number): void {
    if (this.canvas.width === width && this.canvas.height === height) return;
    this.canvas.width = width;
    this.canvas.height = height;
  }

  upload(frame: Frame): void {
    this.terrain.update(frame.terrain);
    this.terrain.uploadTiles(frame.terrainLod);
    const { gl } = this;
    const { units } = frame;
    this.uploadTables(frame);
    this.palette.upload(frame.palette);
    this.fog.upload(frame);
    this.minimap.upload(frame.minimap, frame.orders, frame.shapes);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.uniformBuffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, frame.uniforms.data);
    this.units.write(units);
    const shells = frame.projectileModels;
    this.projectileModels.write(shells.models, shells.modelCount * INSTANCE_FLOATS);
    this.ghostModels.write(frame.ghosts.models, frame.ghosts.modelCount * INSTANCE_FLOATS);
    this.bars.upload(units);
    if (frame.featureBuilds !== this.featureBuilds) {
      this.featureBuilds = frame.featureBuilds;
      this.features.write(frame.features);
      this.wreckPlates.upload(frame.wreckPlates);
    }
    this.icons.upload(units, frame.marks, frame.orders.pictures);
    this.discs.upload(frame.rings, frame.shadowShapes);
    this.shadowMap.fit(frame.shadowMapSize, frame.softShadows);
    this.craters.upload(frame.craters);
    this.groundPlates.upload(frame.groundPlates);
    this.tracks.upload(frame.tracks);
    this.groundContacts.upload(frame.unitContacts);
    this.jets.upload(frame.jets);
    this.orbs.upload(frame.orbs);
    this.sparks.upload(frame.sparks);
    this.waterEffects.upload(frame.water);
    this.snow.upload(frame.snow);
    this.shards.upload(frame.shards);
    this.wreckBeams.upload(frame.wreckBeams);
    this.ranges.upload(frame.ranges);
    this.builds.upload(frame.streams);
    this.orders.upload(frame.orders);
    this.shots.upload(frame.projectiles, frame.effects, frame.trails);
    this.beams.upload(frame.beams);
    this.lightMap.upload(frame);
    this.hills.upload(frame);
    this.clouds.upload(frame.clouds);
    this.fires.upload(frame.fires);
  }

  render(frame: Frame, target?: DrawTarget): void {
    const into = target instanceof GlFramebuffer ? target : null;
    const width = into?.width ?? this.gl.drawingBufferWidth;
    const height = into?.height ?? this.gl.drawingBufferHeight;
    if (into) this.everyProgram();
    this.lookPrograms.begin();
    this.firstDraws.begin(performance.now());
    const timer = this.activeTimer;
    timer?.begin();
    this.frameUniforms();
    this.terrain.drawMatters(this.ground, this.samplers);
    if (frame.shadowMapSize > 0 && this.drawn("shadowMap")) this.drawShadowMap(frame);
    if (frame.lightMapSize > 0 && this.drawn("lights")) this.drawLightMap(frame);
    if (this.multisampled) {
      this.drawInto(this.multisampled.of(width, height).framebuffer, frame, width, height);
      this.multisampled.resolve(into?.framebuffer ?? null);
    } else this.drawInto(into?.framebuffer ?? null, frame, width, height);
    timer?.end();
    this.firstDraws.end();
  }

  readback(frame: Frame): Promise<PixelImage> {
    try {
      this.everyProgram();
      this.render(frame);
      return Promise.resolve(this.readPixels());
    } catch (error) {
      return Promise.reject(error);
    }
  }

  // For a picture that must have everything.
  private everyProgram(): void {
    this.firstDraws.all();
    this.lookPrograms.all();
  }

  /** The canvas as drawn (right after render): rows top to bottom, RGBA. */
  readPixels(): PixelImage {
    const { gl } = this;
    const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const rows = new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rows);
    const bytes = new Uint8Array(rows.length);
    const stride = width * 4;
    for (let y = 0; y < height; y++)
      bytes.set(rows.subarray((height - 1 - y) * stride, (height - y) * stride), y * stride);
    return { bytes, width, height, bytesPerRow: stride, bgra: false };
  }

  offscreen(): DrawTarget {
    return new GlFramebuffer(this.gl, this.canvas.width, this.canvas.height);
  }

  // A fence after what was sent so far, waited for a task at a time (WebGL2 has no promise for it).
  async idle(): Promise<void> {
    const { gl } = this;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) return;
    gl.flush();
    await poll(() => gl.clientWaitSync(sync, 0, 0) !== gl.TIMEOUT_EXPIRED);
    gl.deleteSync(sync);
  }

  timer(frames: number): FrameTimer | null {
    const timer = GlTimer.create(this.gl, frames);
    this.activeTimer = timer;
    if (!timer) return null;
    return {
      read: () => {
        if (this.activeTimer === timer) this.activeTimer = null;
        return timer.read();
      },
    };
  }

  /** Bytes of what the backend holds on the GPU, by kind (estimates from the sizes made). */
  gpuBytes(): Record<string, number> {
    return {
      models: this.models.stats.modelBytes,
      modelTextures: this.models.stats.textureBytes,
      ground: this.ground.bytes,
      groundMatters: this.terrain.matterBytes,
      palette: this.palette.bytes,
      frameBuffers: this.frameBufferBytes,
      fog: this.fog.bytes,
      icons: this.icons.bytes,
      multisampled: this.multisampled?.bytes ?? 0,
      refraction: this.refraction.bytes,
      shadowMap: this.shadowMap.bytes,
      lightMap: this.lightMap.bytes,
      groundShade: this.hills.bytes,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.multisampled?.destroy();
    this.refraction.dispose();
    this.shadowMap.dispose();
    this.lightMap.dispose();
    this.hills.dispose();
    this.fog.dispose();
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  // Binds the frame's uniforms for what is drawn next.
  private frameUniforms(): void {
    const { gl } = this;
    gl.bindBufferBase(gl.UNIFORM_BUFFER, BLOCK_BINDINGS.Frame as number, this.uniformBuffer);
  }

  // What casts shadows, seen from the sun.
  private drawShadowMap({ units, features, softShadows }: Frame): void {
    const { models, unitInputs, featureInputs } = this;
    this.shadowMap.begin();
    models.draw("unitShadows", this.casting(unitInputs), units.casting);
    models.draw("featureShadows", this.casting(featureInputs), features.casting);
    if (softShadows) this.shadowMap.drawRange();
  }

  // The lights of shots, beams and explosions over the ground in view.
  private drawLightMap(frame: Frame): void {
    this.lightMap.draw(frame.lightMapSize);
  }

  private drawInto(
    framebuffer: WebGLFramebuffer | null,
    frame: Frame,
    width: number,
    height: number,
  ): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, width, height);
    const { r, g, b, a } = frame.clear;
    gl.clearColor(r, g, b, a);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    this.draw(frame, framebuffer, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // webgpu's passes/frame-passes.ts draw's order (passes/pass-list.ts names each pass), without the skipped passes.
  private draw(
    frame: Frame,
    framebuffer: WebGLFramebuffer | null,
    width: number,
    height: number,
  ): void {
    const { units, features } = frame;
    const teams = this.teams.texture;
    const settled = !this.unfinished; // with every other program in place
    this.models.drawDepths(
      this.refresh(this.unitInputs),
      settled && this.drawn("units") ? units : null,
    );
    if (this.drawn("ground"))
      this.terrain.draw(
        frame.terrainLod,
        this.ground,
        this.samplers,
        this.fog.field,
        this.shadowMap,
        this.lightMap,
        this.hills,
      );
    if (frame.mapEdge && this.drawn("edge")) this.terrain.drawEdge(this.samplers, frame.edgeView);
    if (frame.uniforms.hasPlane && this.drawn("sky")) this.terrain.drawSky();
    if (frame.showCraters && this.drawn("craters"))
      this.craters.draw(this.terrain.heights, this.samplers);
    if (this.drawn("groundPlates")) this.groundPlates.draw(this.terrain.heights, this.samplers);
    if (this.drawn("wreckPlates")) this.wreckPlates.draw(this.terrain.heights);
    if (this.drawn("tracks")) this.tracks.draw(this.terrain.heights);
    if (this.drawn("groundContacts"))
      this.groundContacts.draw(this.terrain.heights, this.terrain.mapTexture, this.samplers);
    if (this.drawn("features"))
      this.models.draw("features", this.refresh(this.featureInputs), features);
    if (this.drawn("featureShapes")) this.featureShapes.draw(features.otherCount, teams);
    if (this.drawn("rings")) this.discs.drawRings(this.terrain.heights, teams);
    if (this.drawn("ranges")) this.ranges.draw(this.terrain.heights);
    if (this.drawn("shadowShapes"))
      this.discs.drawShadowShapes(this.terrain.heights, frame.softShadows);
    if (this.drawn("units")) this.models.draw("units", this.refresh(this.unitInputs), units);
    if (this.drawn("projectileModels")) this.drawProjectileModels(frame);
    if (this.drawn("unitShapes")) this.unitShapes.draw(units.otherCount, teams);
    if (this.drawn("shards")) this.shards.draw();
    if (this.drawn("cloaked")) this.drawCloaked(frame);
    if (frame.uniforms.hasWater && this.drawn("water")) {
      if (this.refracting) this.refraction.take(framebuffer, width, height);
      this.terrain.drawWater(this.samplers, this.refraction.texture);
    }
    if (this.drawn("waterEffects")) this.waterEffects.draw();
    if (this.drawn("ghosts")) this.drawGhosts(frame); // over the water: not refracted
    if (this.drawn("orbs")) this.orbs.draw();
    if (this.drawn("wreckBeams")) this.wreckBeams.draw();
    if (this.drawn("jets")) this.jets.draw();
    if (this.drawn("shots")) this.shots.draw(this.fog.grid);
    if (this.drawn("beams")) this.beams.draw();
    if (this.drawn("sparks")) this.sparks.draw();
    if (this.drawn("fires")) this.fires.draw(this.fog.grid);
    if (this.drawn("clouds"))
      this.clouds.draw(this.terrain.heights, this.terrain.mapTexture, this.samplers.map);
    if (this.drawn("snow")) this.snow.draw();
    if (this.drawn("builds")) this.builds.draw(teams);
    if (this.drawn("orders")) {
      this.orders.draw();
      if (frame.uniforms.mode !== Mode.Classes) this.icons.drawPictures(teams, this.samplers);
    }
    if (this.drawn("icons")) this.icons.draw(teams, this.samplers);
    if (this.drawn("bars")) this.bars.draw();
    if (frame.uniforms.mode === Mode.Classes || !this.drawn("minimap")) return;
    this.drawMinimap(frame, height);
  }

  // Projectiles drawn as their weapon's model: the units' program over their own instances.
  private drawProjectileModels(frame: Frame): void {
    this.models.draw("units", this.refresh(this.projectileInputs), frame.projectileModels);
  }

  // Cloaked units: see-through, the ghosts' program over the units' instances.
  private drawCloaked(frame: Frame): void {
    this.models.draw("ghosts", this.refresh(this.unitInputs), frame.units.cloaked);
  }

  // Buildings being placed: translucent models (not in the classes pass, which picks what is there).
  private drawGhosts(frame: Frame): void {
    if (frame.uniforms.mode === Mode.Classes) return;
    this.models.draw("ghosts", this.refresh(this.ghostInputs), frame.ghosts);
  }

  private drawn(pass: PassName): boolean {
    return !this.skip.has(pass);
  }

  private drawMinimap(frame: Frame, height: number): void {
    const m = this.minimapInputs;
    m.mapTexture = this.terrain.mapTexture;
    m.fogField = this.fog.field;
    m.teams = this.teams.texture;
    this.minimap.draw(frame.minimap, m, height);
  }

  private modelInputs(instances: InstanceBuffer): ModelInputs {
    const { palette, teams, samplers, shadowMap, lightMap, hills, terrain } = this;
    return {
      palette: palette.texture,
      teams: teams.texture,
      shadowMap,
      lightMap,
      hills,
      mapPicture: terrain.mapTexture,
      mapSampler: samplers.map,
      sampler: samplers.model,
      instances: instances.buffer,
    };
  }

  // The inputs with the textures and sampler of now (each may be made again).
  private refresh(inputs: ModelInputs): ModelInputs {
    inputs.palette = this.palette.texture;
    inputs.teams = this.teams.texture;
    inputs.shadowMap = this.shadowMap;
    inputs.mapPicture = this.terrain.mapTexture;
    inputs.mapSampler = this.samplers.map;
    inputs.sampler = this.samplers.model;
    return inputs;
  }

  // The inputs refreshed, for drawing into the shadow map.
  private casting(inputs: ModelInputs): ModelInputs {
    this.refresh(inputs).shadowMap = null;
    return inputs;
  }

  // The tables that were replaced since the last upload.
  private uploadTables({ tables }: Frame): void {
    const { uploaded } = this;
    if (uploaded.take(tables.unitSizes)) this.unitShapes.defs.set(tables.unitSizes.data);
    if (uploaded.take(tables.teamColours)) this.teams.set(tables.teamColours.data);
    if (uploaded.take(tables.featureSizes)) this.featureShapes.defs.set(tables.featureSizes.data);
    if (uploaded.take(tables.weapons)) this.shots.setWeapons(tables.weapons.data);
  }

  private readonly onContextLost = (): void => this.lost();

  private lost(): void {
    if (this.disposed) return;
    this.onLost?.({ reason: "context-lost", message: "the WebGL2 context was lost" });
  }
}
