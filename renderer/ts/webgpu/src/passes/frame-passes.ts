// The GPU side: pipelines, buffers and the encoding of one frame (terrain, the
// map beyond its edges, unit models, boxes or markers of units without one, water). Everything is created
// once; a frame only writes the uniforms and the instances. The map texture, the
// unit sizes, the models and the team colours change rarely and are written when
// they do.

import {
  BAR_FLOATS,
  BAR_VERTICES,
  type DrawTables,
  type FeatureBatches,
  type Frame,
  type GroundTextures,
  INSTANCE_FLOATS,
  MATTER_LOOKS,
  MAX_TEAMS,
  Mode,
  type Quality,
  slotsOf,
  TableVersions,
  type TerrainLod,
  type TerrainPatches,
  type TextureData,
  TILE_LEVELS,
  TILE_WORDS,
  terrainPatches,
  UNIFORM_FLOATS,
  waveTexture,
} from "../../../scene/dist/index.js";
import { type BindingResource, bindGroup } from "../backend/bind-groups.ts";
import { gpuBuffer } from "../backend/buffers.ts";
import type { LaterPipelines } from "../backend/later-pipelines.ts";
import { SlotBuffer } from "../backend/slots.ts";
import { linearSampler, uploadTexture } from "../backend/textures.ts";
import { BAR_SHADER, TERRAIN_SHADER, UNIT_SHADER, WATER_SHADER } from "../shaders/wgsl.ts";
import { beamPass } from "./beams.ts";
import { buildPass } from "./build.ts";
import { CloudGpu } from "./clouds.ts";
import { CraterGpu } from "./craters.ts";
import { EdgeGpu } from "./edge.ts";
import { FireGpu } from "./fires.ts";
import { FogGpu } from "./fog.ts";
import { GroundGpu } from "./ground.ts";
import { GroundContactGpu } from "./ground-contacts.ts";
import { groundFormTexture } from "./ground-form.ts";
import { GroundMatterGpu } from "./ground-matter.ts";
import { GroundMatterMapGpu } from "./ground-matter-map.ts";
import { GroundPlateGpu } from "./ground-plates.ts";
import { GroundShadeGpu } from "./ground-shade.ts";
import { IconGpu } from "./icons.ts";
import type { InstancedPass, LaterInstancedPass } from "./instanced-pass.ts";
import { jetPass } from "./jets.ts";
import { LightMap } from "./light-map.ts";
import { MinimapGpu } from "./minimap.ts";
import { type ModelInputs, ModelInstances } from "./model-instances.ts";
import { modelLayouts, UnitModels } from "./models.ts";
import { noiseTexture } from "./noise.ts";
import { orbPass } from "./orbs.ts";
import { OrdersGpu } from "./orders.ts";
import { PiecePalette } from "./palette.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";
import type { FirstPipelines, LaterMade, Pipelines } from "./pipelines.ts";
import { rangeRingsPass } from "./range-rings.ts";
import { RefractionCopy } from "./refraction.ts";
import { selectionPass } from "./selection.ts";
import { ShadowMap } from "./shadow-map.ts";
import { ShadowRange } from "./shadow-range.ts";
import { shadowShapePass } from "./shadow-shapes.ts";
import { shardPass } from "./shards.ts";
import { Shots } from "./shots.ts";
import { SkyGpu } from "./sky.ts";
import { snowPass } from "./snow.ts";
import { sparkPass } from "./sparks.ts";
import { TerrainHeightsGpu } from "./terrain-heights.ts";
import { trackPass } from "./tracks.ts";
import { ViewGpu } from "./view.ts";
import { waterEffectPass } from "./water-effects.ts";
import { wreckBeamPass } from "./wreck-beams.ts";
import { wreckPlatePass } from "./wreck-plates.ts";

// Depth tested and written.
const opaque = (code: string, constants?: Record<string, number>): PipelineSpec => ({
  code,
  depthCompare: "less",
  depthWrite: true,
  constants,
});

/** The pipelines drawn with here; the other passes have their own (pipelines.ts lists all). */
export const FRAME_PIPELINES = {
  terrain: opaque(TERRAIN_SHADER),
  units: opaque(UNIT_SHADER),
  featureShapes: opaque(UNIT_SHADER, { FEATURES: 1 }),
  water: { code: WATER_SHADER, blend: PREMULTIPLIED_BLEND, depthCompare: "less" },
  bars: { code: BAR_SHADER, depthCompare: "always" }, // over everything
} satisfies Record<string, PipelineSpec>;

/** Discards nothing, so that the GPU does not shade hidden ground. A few pixels differ by a rounding. */
export const WHOLE_TERRAIN_PIPELINE: PipelineSpec = {
  ...opaque(TERRAIN_SHADER),
  fragmentEntry: "fsWhole",
};

// The map's colour, stretched over the terrain: BC1 levels as the SMF stores
// them, or decoded RGBA levels for adapters without BC.
export type MapTexture = TextureData;

/** What the passes are made for: the interface's tables that their buffers follow or not. */
interface PassSizes {
  features: boolean; // the interface has a feature table
  gridCells: number; // of its view grid
}

export class FramePasses {
  readonly models: UnitModels;
  readonly palette: PiecePalette;
  readonly icons: IconGpu;
  readonly ground: GroundGpu;
  private readonly shots: Shots;
  private readonly builds: LaterInstancedPass;
  private readonly beams: LaterInstancedPass;
  private readonly clouds: CloudGpu;
  private readonly fires: FireGpu;
  private readonly orders: OrdersGpu;
  private readonly view: ViewGpu;
  private readonly selection: InstancedPass;
  private readonly ranges: LaterInstancedPass;
  private readonly shadowShapes: LaterInstancedPass;
  private readonly shadowMap: ShadowMap;
  private readonly shadowRange: ShadowRange;
  private readonly lightMap: LightMap;
  private readonly hills: GroundShadeGpu;
  private readonly form: GPUTextureView; // ground-form.ts
  private readonly matter: GroundMatterGpu;
  private readonly matterMap: GroundMatterMapGpu;
  readonly craters: CraterGpu;
  readonly groundPlates: GroundPlateGpu;
  private readonly wreckPlates: InstancedPass;
  private readonly groundContacts: GroundContactGpu;
  private readonly tracks: LaterInstancedPass;
  private readonly jets: LaterInstancedPass;
  private readonly orbs: LaterInstancedPass;
  private readonly sparks: LaterInstancedPass;
  private readonly waterEffects: LaterInstancedPass;
  private readonly snow: LaterInstancedPass;
  private readonly shards: LaterInstancedPass;
  private readonly wreckBeams: LaterInstancedPass;
  private readonly fog: FogGpu;
  private readonly minimap: MinimapGpu;
  private readonly edge: EdgeGpu;
  private readonly sky: SkyGpu;
  private readonly uniformBuffer: GPUBuffer;
  private readonly instances: SlotBuffer; // boxes and markers
  private readonly modelInstances: ModelInstances;
  private readonly projectileModelInstances: ModelInstances;
  private readonly ghostInstances: ModelInstances;
  private readonly bars: SlotBuffer;
  private readonly barPipeline: GPURenderPipeline;
  private barBindGroup: GPUBindGroup;
  private readonly features: FeatureGpu | null;
  private readonly terrainHeights: TerrainHeightsGpu; // the heights and their normals, kept current
  private readonly heightBuffer: GPUBuffer;
  private readonly teamBuffer: GPUBuffer;
  private defBuffer: GPUBuffer;
  private readonly later: LaterPipelines;
  private readonly anyTerrain: GPURenderPipeline;
  private readonly mayBeWhole: boolean; // the terrain, at a quality with looks
  private looks = false;
  private modelsWanted = false;
  private terrainPipeline: GPURenderPipeline;
  private readonly unitPipeline: GPURenderPipeline;
  private readonly waterPipeline: GPURenderPipeline;
  private terrainBindGroups: [GPUBindGroup, GPUBindGroup]; // by the fog field drawn with
  private unitBindGroup: GPUBindGroup;
  private waterBindGroup: GPUBindGroup;
  private readonly refraction: RefractionCopy;
  private readonly waves: GPUTexture; // the water's wave normals (scene wave-texture.ts)
  private readonly waveSampler: GPUSampler;
  private refracting = false;
  private sampler: GPUSampler;
  private repeatSampler: GPUSampler;
  private mapTexture: GPUTexture;
  private readonly groundNormalView: GPUTextureView; // the heightmap's normals (ground-normals.ts)
  private readonly patches: TerrainPatches; // each level's patch: its triangles over shared vertices
  private readonly patchIndices: GPUBuffer;
  private readonly drawnTiles: GPUBuffer; // the tiles drawn (terrain-lod.ts)
  private readonly device: GPUDevice;
  private readonly uploaded = new TableVersions();
  private featureBuilds = -1; // the feature instances last uploaded

  // pipelines: what the passes draw with, made for the target (with multisampling
  // or without); frame: the frame these passes draw (its heightmap, terrain grid
  // and piece palette are fixed).
  constructor(device: GPUDevice, pipelines: Pipelines, frame: Frame, sizes: PassSizes) {
    const { render, later } = pipelines;
    const { made } = later;
    this.device = device;
    this.later = later;
    this.view = new ViewGpu(device, sizes.gridCells);
    this.fog = new FogGpu(device, pipelines.fogFold, frame.view.gridWidth, frame.view.gridHeight);
    this.minimap = new MinimapGpu(device, render);
    this.uniformBuffer = gpuBuffer(device, UNIFORM_FLOATS * 4, GPUBufferUsage.UNIFORM);
    const storage = GPUBufferUsage.STORAGE;
    this.instances = new SlotBuffer(device, storage, INSTANCE_FLOATS * 4);
    this.bars = new SlotBuffer(device, storage, BAR_FLOATS * 4);
    this.terrainHeights = new TerrainHeightsGpu(device, frame);
    this.heightBuffer = this.terrainHeights.heights;
    this.drawnTiles = gpuBuffer(device, frame.terrainLod.words.byteLength, GPUBufferUsage.STORAGE);
    this.groundNormalView = this.terrainHeights.normals.createView();
    this.edge = new EdgeGpu(device, render.edge, {
      uniforms: this.uniformBuffer,
      heights: this.heightBuffer,
      normals: this.groundNormalView,
    });
    this.sky = new SkyGpu(device, render.sky, this.uniformBuffer);
    this.teamBuffer = gpuBuffer(device, MAX_TEAMS * 16, GPUBufferUsage.STORAGE);
    this.defBuffer = gpuBuffer(device, 16, GPUBufferUsage.STORAGE);
    this.anyTerrain = render.terrain;
    this.mayBeWhole = !frame.uniforms.voidWater;
    this.terrainPipeline = render.terrain;
    this.unitPipeline = render.units;
    this.waterPipeline = render.water;
    const layouts = modelLayouts(device);
    this.models = new UnitModels(device, layouts.material, () => this.wantModels());
    this.barPipeline = render.bars;
    this.barBindGroup = this.makeBarBindGroup();
    this.builds = buildPass(device, () => made.builds, this.uniformBuffer, this.teamBuffer);
    this.beams = beamPass(device, () => made.beams, this.uniformBuffer);
    this.clouds = new CloudGpu(device, made, this.uniformBuffer, this.heightBuffer);
    this.fires = new FireGpu(device, () => made.fires, this.uniformBuffer, this.view.buffer);
    this.orders = new OrdersGpu(device, () => made.orders, this.uniformBuffer);
    this.icons = new IconGpu(device, render.icons, this.uniformBuffer, this.teamBuffer);
    this.selection = selectionPass(device, render.selection, {
      uniforms: this.uniformBuffer,
      heights: this.heightBuffer,
      teams: this.teamBuffer,
    });
    this.ranges = rangeRingsPass(device, () => made.ranges, {
      uniforms: this.uniformBuffer,
      heights: this.heightBuffer,
    });
    this.shadowShapes = shadowShapePass(device, () => made.shadowShapes, {
      uniforms: this.uniformBuffer,
      heights: this.heightBuffer,
    });
    const onGround = { uniforms: this.uniformBuffer, heights: this.heightBuffer };
    this.craters = new CraterGpu(device, () => made.craters, onGround);
    this.groundPlates = new GroundPlateGpu(device, () => made.groundPlates, onGround);
    this.wreckPlates = wreckPlatePass(device, render.wreckPlates, onGround);
    this.groundContacts = new GroundContactGpu(device, () => made.groundContacts, onGround);
    this.tracks = trackPass(device, () => made.tracks, onGround);
    this.jets = jetPass(device, () => made.jets, this.uniformBuffer);
    this.orbs = orbPass(device, () => made.orbs, this.uniformBuffer);
    this.sparks = sparkPass(device, () => made.sparks, this.uniformBuffer);
    this.waterEffects = waterEffectPass(device, () => made.waterEffects, this.uniformBuffer);
    this.snow = snowPass(device, () => made.snow, this.uniformBuffer);
    this.shards = shardPass(device, () => made.shards, this.uniformBuffer);
    this.wreckBeams = wreckBeamPass(device, () => made.wreckBeams, this.uniformBuffer);
    this.palette = new PiecePalette(device, frame.palette);
    this.shots = new Shots(device, this.uniformBuffer, made, this.view.buffer);
    this.sampler = linearSampler(device, "clamp-to-edge", 1);
    this.repeatSampler = linearSampler(device, "repeat", 4);
    this.mapTexture = placeholderTexture(device);
    this.ground = new GroundGpu(device);
    this.waves = uploadTexture(device, waveTexture());
    this.waveSampler = linearSampler(device, "repeat", 1);
    this.shadowMap = new ShadowMap(device);
    this.shadowRange = new ShadowRange(device, made);
    this.lightMap = new LightMap(device, () => made.lights, this.uniformBuffer);
    this.hills = new GroundShadeGpu(device);
    this.form = groundFormTexture(device, frame.heightmap).createView();
    this.matter = new GroundMatterGpu(device);
    this.matterMap = new GroundMatterMapGpu(device, () => made.groundMatterMap, frame.heightmap);
    this.terrainBindGroups = this.makeTerrainBindGroups();
    this.bindMapTexture();
    this.unitBindGroup = this.makeUnitBindGroup();
    this.refraction = new RefractionCopy(device, pipelines.target);
    this.waterBindGroup = this.makeWaterBindGroup();
    const modelInputs = {
      layouts,
      uniforms: this.uniformBuffer,
      teams: this.teamBuffer,
      palette: this.palette,
      shadows: this.shadowMap,
      shadowRange: this.shadowRange,
      lights: this.lightMap,
      hills: this.hills,
      mapPicture: () => this.mapTexture.createView(),
      noise: noiseTexture(device),
    };
    this.modelInstances = new ModelInstances(
      device,
      made,
      { any: "models", whole: "wholeModels" },
      modelInputs,
      { any: "modelShadows", whole: "wholeModelShadows" },
      "ghosts",
    );
    this.projectileModelInstances = new ModelInstances(
      device,
      made,
      { any: "models" },
      modelInputs,
    );
    this.ghostInstances = new ModelInstances(device, made, { any: "ghosts" }, modelInputs);
    this.features = sizes.features ? new FeatureGpu(device, render, made, modelInputs) : null;
    this.patches = terrainPatches();
    this.patchIndices = gpuBuffer(device, this.patches.indices.byteLength, GPUBufferUsage.INDEX);
    device.queue.writeBuffer(this.patchIndices, 0, this.patches.indices);
  }

  // Draws the terrain with this texture from now on.
  setMapTexture(texture: MapTexture): void {
    const gpu = uploadTexture(this.device, texture);
    this.mapTexture.destroy();
    this.mapTexture = gpu;
    this.matterMap.outdate();
    this.terrainBindGroups = this.makeTerrainBindGroups();
    this.bindMapTexture();
    this.rebindModels();
  }

  // Draws the ground with these textures (or none: the minimap alone) from now on.
  setGround(ground: GroundTextures | null): void {
    this.ground.set(ground);
    this.matterMap.outdate();
    this.terrainBindGroups = this.makeTerrainBindGroups();
  }

  // The quality settings' samplers (anisotropy) and what else is drawn with.
  setQuality(quality: Quality): void {
    this.looks = Boolean(quality.look);
    if (this.looks) this.later.want("looks").catch(() => {}); // the device told of it
    // with one sample a pixel some of the units' pixels come out a little different
    this.modelInstances.wholeApart = quality.samples > 1;
    this.wantWholeModels();
    this.sampler = linearSampler(this.device, "clamp-to-edge", quality.tileAnisotropy);
    this.repeatSampler = linearSampler(this.device, "repeat", quality.tileAnisotropy);
    const matter = ((quality.look ?? 0) & MATTER_LOOKS) !== 0;
    this.matter.want(matter);
    this.matterMap.want(matter);
    this.terrainPipeline = this.terrainNow();
    this.terrainBindGroups = this.makeTerrainBindGroups();
    this.bindMapTexture();
    this.models.setAnisotropy(quality.modelAnisotropy);
    this.refracting = quality.effects.waterRefraction;
  }

  // What models are drawn with, made from the first call on; resolves once they can be drawn.
  private wantModels(): Promise<void> {
    this.modelsWanted = true;
    const made = this.later.want("models");
    this.wantWholeModels();
    return made;
  }

  // Until they are made whole models are drawn as any other.
  private wantWholeModels(): void {
    if (this.modelsWanted && this.modelInstances.wholeApart)
      this.later.want("wholeModels").catch(() => {}); // the device told of it
  }

  // The looks' ground is drawn by its cheaper pipeline, once that is made.
  private terrainNow(): GPURenderPipeline {
    const whole = this.looks && this.mayBeWhole ? this.later.made.wholeTerrain : null;
    return whole ?? this.anyTerrain;
  }

  // Draws the terrain with the pipeline made meanwhile.
  private takeTerrain(): void {
    const now = this.terrainNow();
    if (now === this.terrainPipeline) return;
    this.terrainPipeline = now;
    this.terrainBindGroups = this.makeTerrainBindGroups();
  }

  /**
   * The copy of the picture before the water to fill for a target `width` ×
   * `height`, or null when the frame is drawn in one pass (no water, or the
   * refraction effect off).
   */
  refractionFor(frame: Frame, width: number, height: number): GPUTexture | null {
    if (!this.refracting || !frame.uniforms.hasWater) return null;
    if (this.refraction.fit(width, height)) this.waterBindGroup = this.makeWaterBindGroup();
    return this.refraction.texture;
  }

  private makeWaterBindGroup(): GPUBindGroup {
    return bindGroup(this.device, this.waterPipeline, [
      this.uniformBuffer,
      this.heightBuffer,
      this.refraction.texture.createView(),
      this.refraction.sampler,
      this.waves.createView(),
      this.waveSampler,
    ]);
  }

  // What changed in the frame: its tables when replaced, the piece pages, the
  // view's grid when new, the uniforms and the instances, the features when
  // rebuilt, the shots of a new read.
  upload(frame: Frame): void {
    this.reserve(frame);
    this.takeTerrain();
    const reshaped = this.terrainHeights.update(frame.terrain);
    const lod = frame.terrainLod;
    this.device.queue.writeBuffer(this.drawnTiles, 0, lod.words, 0, lod.count * TILE_WORDS);
    this.uploadTables(frame.tables);
    const relit = this.lightMap.upload(frame);
    const reshaded = this.hills.upload(frame);
    const reranged = this.shadowRange.fit(frame.softShadows ? frame.shadowMapSize : 0);
    const remapped = this.shadowMap.fit(frame.shadowMapSize) || reranged || relit || reshaded;
    if (remapped) this.terrainBindGroups = this.makeTerrainBindGroups();
    const replaced = this.palette.upload();
    if (replaced || remapped) this.rebindModels();
    this.view.upload(frame.view);
    this.fog.fold(frame);
    this.minimap.upload(frame.minimap, frame.shapes);
    this.device.queue.writeBuffer(this.uniformBuffer, 0, frame.uniforms.data);
    this.matterMap.update(reshaped, () => this.matterMapResources());
    const { units } = frame;
    this.modelInstances.write(units.models, units.modelCount);
    this.instances.write(units.others, units.otherCount * INSTANCE_FLOATS);
    const shells = frame.projectileModels;
    this.projectileModelInstances.write(shells.models, shells.modelCount);
    this.ghostInstances.write(frame.ghosts.models, frame.ghosts.modelCount);
    this.bars.write(units.bars, units.barCount * BAR_FLOATS);
    if (frame.featureBuilds !== this.featureBuilds) {
      this.featureBuilds = frame.featureBuilds;
      this.features?.upload(frame.features);
      this.wreckPlates.upload(frame.wreckPlates.data, frame.wreckPlates.count);
    }
    this.icons.upload(units, frame.marks, frame.orders.pictures);
    this.selection.upload(frame.rings.data, frame.rings.count);
    this.ranges.upload(frame.ranges.data, frame.ranges.count);
    this.shadowShapes.upload(frame.shadowShapes.data, frame.shadowShapes.count);
    this.builds.upload(frame.streams.data, frame.streams.count);
    this.orders.upload(frame.orders);
    this.shots.upload(frame.projectiles, frame.effects, frame.trails);
    this.beams.upload(frame.beams.data, frame.beams.count);
    this.clouds.upload(frame.clouds);
    this.fires.upload(frame.fires);
    this.craters.upload(frame.craters);
    this.groundPlates.upload(frame.groundPlates);
    this.groundContacts.upload(frame.unitContacts);
    this.tracks.upload(frame.tracks.data, frame.tracks.count);
    this.jets.upload(frame.jets.data, frame.jets.count);
    this.orbs.upload(frame.orbs.data, frame.orbs.count);
    this.sparks.upload(frame.sparks.data, frame.sparks.count);
    this.waterEffects.upload(frame.water.data, frame.water.count);
    this.snow.upload(frame.snow.data, frame.snow.count);
    this.shards.upload(frame.shards.data, frame.shards.count);
    this.wreckBeams.upload(frame.wreckBeams.data, frame.wreckBeams.count);
  }

  /** Bytes of the buffers that follow the frame's arrays (instances, rings, dots, ...). */
  get frameBytes(): number {
    const buffers = [
      this.instances,
      this.modelInstances,
      this.projectileModelInstances,
      this.ghostInstances,
      this.bars,
    ];
    const passes = [
      this.minimap,
      this.beams,
      this.builds,
      this.icons,
      this.selection,
      this.ranges,
      this.shadowShapes,
      this.craters,
      this.groundPlates,
      this.wreckPlates,
      this.groundContacts,
      this.tracks,
      this.jets,
      this.orbs,
      this.sparks,
      this.waterEffects,
      this.snow,
      this.shards,
      this.wreckBeams,
      this.shots,
      this.lightMap,
      this.shadowRange,
      this.hills,
    ];
    return (
      buffers.reduce((sum, b) => sum + b.bytes, 0) +
      passes.reduce((sum, p) => sum + p.bytes, 0) +
      (this.features?.bytes ?? 0)
    );
  }

  // Room for what the frame holds, before it is written: the buffers follow
  // the frame's arrays, and what binds a buffer that was replaced binds it again.
  private reserve(frame: Frame): void {
    const { units, projectileModels } = frame;
    if (this.instances.reserve(slotsOf(units.others, INSTANCE_FLOATS)))
      this.unitBindGroup = this.makeUnitBindGroup();
    this.modelInstances.reserve(units.models);
    this.projectileModelInstances.reserve(projectileModels.models);
    this.ghostInstances.reserve(frame.ghosts.models);
    if (this.bars.reserve(slotsOf(units.bars, BAR_FLOATS)))
      this.barBindGroup = this.makeBarBindGroup();
    this.features?.reserve(frame.features);
  }

  draw(pass: GPURenderPassEncoder, frame: Frame): void {
    this.drawBelow(pass, frame);
    this.drawAbove(pass, frame);
  }

  /** The pass that draws the shadow map, or null if the frame has none. */
  shadowPass(
    frame: Frame,
    timestampWrites?: GPURenderPassTimestampWrites,
  ): GPURenderPassDescriptor | null {
    return frame.shadowMapSize > 0 ? this.shadowMap.pass(timestampWrites) : null;
  }

  /** Draws what casts shadows, into the shadow map. */
  drawShadows(pass: GPURenderPassEncoder, frame: Frame): void {
    const { casting } = frame.units;
    this.modelInstances.drawShadows(pass, this.models, casting);
    this.features?.drawShadows(pass, frame.features, this.models);
  }

  /** What is read of the shadow map beside itself, once it is drawn. */
  rangeShadows(encoder: GPUCommandEncoder, frame: Frame): void {
    if (frame.softShadows) this.shadowRange.draw(encoder, this.shadowMap.view);
  }

  /** Draws the frame's lights into the light map. */
  drawLights(encoder: GPUCommandEncoder, timestampWrites?: GPURenderPassTimestampWrites): void {
    this.lightMap.draw(encoder, timestampWrites);
  }

  /** What is drawn before the water (the refraction copy is made of it). */
  drawBelow(pass: GPURenderPassEncoder, frame: Frame): void {
    const { units } = frame;
    this.drawTerrain(pass, frame.terrainLod);
    if (frame.mapEdge) this.edge.draw(pass, frame.edgeView);
    if (frame.uniforms.hasPlane) this.sky.draw(pass);
    if (frame.showCraters) this.craters.draw(pass);
    this.groundPlates.draw(pass);
    this.wreckPlates.draw(pass);
    this.tracks.draw(pass);
    this.groundContacts.draw(pass);
    this.features?.draw(pass, frame.features, this.models);
    this.selection.draw(pass);
    this.ranges.draw(pass);
    this.shadowShapes.draw(pass);
    this.modelInstances.draw(pass, this.models, units);
    const shells = frame.projectileModels; // drawn as their weapon's model
    this.projectileModelInstances.draw(pass, this.models, shells);
    if (units.otherCount > 0) {
      pass.setPipeline(this.unitPipeline);
      pass.setBindGroup(0, this.unitBindGroup);
      pass.draw(36, units.otherCount);
    }
    this.shards.draw(pass);
    const { cloaked } = units;
    this.modelInstances.drawBlended(pass, this.models, cloaked);
  }

  /** The water and what is drawn over it. */
  drawAbove(pass: GPURenderPassEncoder, frame: Frame): void {
    const { units } = frame;
    if (frame.uniforms.hasWater) {
      pass.setPipeline(this.waterPipeline);
      pass.setBindGroup(0, this.waterBindGroup);
      pass.draw(6);
    }
    this.waterEffects.draw(pass);
    // Buildings being placed, over the water (a ghost on a shallow place is not refracted); not
    // in the classes pass, which picks what is there.
    if (frame.uniforms.mode !== Mode.Classes)
      this.ghostInstances.draw(pass, this.models, frame.ghosts);
    this.orbs.draw(pass);
    this.wreckBeams.draw(pass);
    this.jets.draw(pass);
    this.shots.draw(pass);
    this.beams.draw(pass);
    this.sparks.draw(pass);
    this.fires.draw(pass);
    this.clouds.draw(pass);
    this.snow.draw(pass);
    this.builds.draw(pass);
    this.orders.draw(pass);
    if (frame.uniforms.mode !== Mode.Classes) this.icons.drawPictures(pass);
    this.icons.draw(pass);
    if (units.barCount > 0) {
      pass.setPipeline(this.barPipeline);
      pass.setBindGroup(0, this.barBindGroup);
      pass.draw(BAR_VERTICES, units.barCount);
    }
    if (frame.uniforms.mode !== Mode.Classes)
      this.minimap.draw(pass, frame.minimap, this.fog.current, this.orders.count); // last: it sets the scissor
  }

  // Each level's tiles: one instanced draw of its patch.
  private drawTerrain(pass: GPURenderPassEncoder, lod: TerrainLod): void {
    const { patches } = this;
    pass.setPipeline(this.terrainPipeline);
    pass.setBindGroup(0, this.terrainBindGroups[this.fog.current] as GPUBindGroup);
    pass.setIndexBuffer(this.patchIndices, "uint32");
    for (let level = 0; level < TILE_LEVELS; level++) {
      const count = lod.counts[level] as number;
      if (count === 0) continue;
      const indices = patches.counts[level] as number;
      pass.drawIndexed(indices, count, patches.first[level], 0, lod.first[level]);
    }
  }

  // The tables that were replaced since the last upload.
  private uploadTables(tables: DrawTables): void {
    const { uploaded } = this;
    if (uploaded.take(tables.unitSizes)) this.setUnitSizes(tables.unitSizes.data);
    if (uploaded.take(tables.teamColours))
      this.device.queue.writeBuffer(this.teamBuffer, 0, tables.teamColours.data);
    if (uploaded.take(tables.featureSizes)) this.features?.setDefs(tables.featureSizes.data);
    if (uploaded.take(tables.weapons)) this.shots.setWeapons(tables.weapons.data);
  }

  // Box sizes by unit definition id (tables.ts unitSizes).
  private setUnitSizes(sizes: Float32Array): void {
    if (sizes.byteLength > this.defBuffer.size) {
      this.defBuffer.destroy();
      this.defBuffer = gpuBuffer(this.device, sizes.byteLength, GPUBufferUsage.STORAGE);
      this.unitBindGroup = this.makeUnitBindGroup();
    }
    this.device.queue.writeBuffer(this.defBuffer, 0, sizes);
  }

  // One for each of the fog's two fields.
  private makeTerrainBindGroups(): [GPUBindGroup, GPUBindGroup] {
    const group = (fog: GPUBuffer) =>
      bindGroup(this.device, this.terrainPipeline, [
        this.uniformBuffer,
        this.heightBuffer,
        this.mapTexture.createView(),
        this.sampler,
        this.ground.uniforms,
        ...this.ground.resources,
        this.repeatSampler,
        fog,
        this.groundNormalView,
        this.ground.specularView,
        this.drawnTiles,
        this.waves.createView(),
        this.waveSampler,
        this.shadowMap.view,
        this.shadowMap.sampler,
        ...this.lightMap.resources,
        this.hills.view,
        this.form,
        this.matter.view,
        this.matterMap.view,
        this.shadowRange.view,
      ]);
    return [group(this.fog.buffers[0]), group(this.fog.buffers[1])];
  }

  // What shaders/ground-matter-map.wgsl reads.
  private matterMapResources(): BindingResource[] {
    const [, distribution, splatNormals] = this.ground.resources as [
      GPUTextureView,
      GPUTextureView,
      GPUTextureView,
    ];
    return [
      this.uniformBuffer,
      this.mapTexture.createView(),
      this.sampler,
      this.ground.uniforms,
      distribution,
      splatNormals,
      this.groundNormalView,
    ];
  }

  // What reads the map's picture and its sampler: the minimap (also the fog and the team
  // colours) and the map beyond its edges.
  private bindMapTexture(): void {
    this.edge.bind(this.mapTexture.createView(), this.sampler);
    this.clouds.bind(this.mapTexture.createView(), this.sampler);
    this.groundContacts.bind(this.mapTexture.createView(), this.sampler);
    this.minimap.bind({
      uniforms: this.uniformBuffer,
      heights: this.heightBuffer,
      teams: this.teamBuffer,
      mapTexture: this.mapTexture,
      sampler: this.sampler,
      fogFields: this.fog.buffers,
      orders: this.orders.segments,
    });
  }

  private rebindModels(): void {
    for (const set of this.modelSets()) set.rebind();
    this.features?.rebind();
  }

  private modelSets(): ModelInstances[] {
    return [this.modelInstances, this.projectileModelInstances, this.ghostInstances];
  }

  private makeBarBindGroup(): GPUBindGroup {
    return bindGroup(this.device, this.barPipeline, [this.uniformBuffer, this.bars.buffer]);
  }

  private makeUnitBindGroup(): GPUBindGroup {
    return bindGroup(this.device, this.unitPipeline, [
      this.uniformBuffer,
      this.instances.buffer,
      this.defBuffer,
      this.teamBuffer,
    ]);
  }
}

// A white 1x1 texture until the map's arrives.
function placeholderTexture(device: GPUDevice): GPUTexture {
  const texture = device.createTexture({
    size: [1, 1],
    format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture({ texture }, Uint8Array.of(255, 255, 255, 255), {}, [1, 1]);
  return texture;
}

// The features' side of the GPU: their instance buffers, the model
// pipeline with FEATURES set (sharing the units' models and materials) and
// the box pipeline with FEATURES set for features without a model.
class FeatureGpu {
  private readonly device: GPUDevice;
  private readonly modelInstances: ModelInstances;
  private readonly shapeInstances: SlotBuffer;
  private defBuffer: GPUBuffer;
  private readonly shapePipeline: GPURenderPipeline;
  private readonly uniforms: GPUBuffer;
  private readonly teams: GPUBuffer;
  private shapeGroup: GPUBindGroup;

  constructor(device: GPUDevice, pipelines: FirstPipelines, made: LaterMade, inputs: ModelInputs) {
    this.device = device;
    this.uniforms = inputs.uniforms;
    this.teams = inputs.teams;
    this.modelInstances = new ModelInstances(device, made, { any: "featureModels" }, inputs, {
      any: "featureShadows",
    });
    this.shapeInstances = new SlotBuffer(device, GPUBufferUsage.STORAGE, INSTANCE_FLOATS * 4);
    this.defBuffer = gpuBuffer(device, 16, GPUBufferUsage.STORAGE);
    this.shapePipeline = pipelines.featureShapes;
    this.shapeGroup = this.makeShapeGroup();
  }

  setDefs(sizes: Float32Array): void {
    if (sizes.byteLength > this.defBuffer.size) {
      this.defBuffer.destroy();
      this.defBuffer = gpuBuffer(this.device, sizes.byteLength, GPUBufferUsage.STORAGE);
      this.shapeGroup = this.makeShapeGroup();
    }
    this.device.queue.writeBuffer(this.defBuffer, 0, sizes);
  }

  get bytes(): number {
    return this.modelInstances.bytes + this.shapeInstances.bytes;
  }

  // Room for the features' instances (and, if the buffers were replaced, the
  // bind groups made again).
  reserve(features: FeatureBatches): void {
    this.modelInstances.reserve(features.models);
    if (this.shapeInstances.reserve(slotsOf(features.others, INSTANCE_FLOATS)))
      this.shapeGroup = this.makeShapeGroup();
  }

  // Binds the piece palette (rest poses) and the shadow map again (one was replaced).
  rebind(): void {
    this.modelInstances.rebind();
  }

  upload(features: FeatureBatches): void {
    this.modelInstances.write(features.models, features.modelCount);
    this.shapeInstances.write(features.others, features.otherCount * INSTANCE_FLOATS);
  }

  draw(pass: GPURenderPassEncoder, features: FeatureBatches, models: UnitModels): void {
    this.modelInstances.draw(pass, models, features);
    if (features.otherCount > 0) {
      pass.setPipeline(this.shapePipeline);
      pass.setBindGroup(0, this.shapeGroup);
      pass.draw(36, features.otherCount);
    }
  }

  drawShadows(pass: GPURenderPassEncoder, { casting }: FeatureBatches, models: UnitModels): void {
    this.modelInstances.drawShadows(pass, models, casting);
  }

  private makeShapeGroup(): GPUBindGroup {
    return bindGroup(this.device, this.shapePipeline, [
      this.uniforms,
      this.shapeInstances.buffer,
      this.defBuffer,
      this.teams,
    ]);
  }
}
