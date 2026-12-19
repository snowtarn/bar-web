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
import { bindGroup } from "../backend/bind-groups.ts";
import { gpuBuffer } from "../backend/buffers.ts";
import type { RenderTarget } from "../backend/render-target.ts";
import { SlotBuffer } from "../backend/slots.ts";
import { linearSampler, uploadTexture } from "../backend/textures.ts";
import {
  BAR_SHADER,
  EFFECT_SHADER,
  MODEL_SHADER,
  PROJECTILE_SHADER,
  TERRAIN_SHADER,
  TRAIL_SHADER,
  UNIT_SHADER,
  WATER_SHADER,
} from "../shaders/wgsl.ts";
import { blobShadowPass } from "./blob-shadows.ts";
import { buildPass } from "./build.ts";
import { CloudGpu } from "./clouds.ts";
import { CraterGpu } from "./craters.ts";
import { EdgeGpu } from "./edge.ts";
import { FogGpu } from "./fog.ts";
import { GroundGpu } from "./ground.ts";
import { IconGpu } from "./icons.ts";
import type { InstancedPass } from "./instanced-pass.ts";
import { MinimapGpu } from "./minimap.ts";
import { type ModelInputs, ModelInstances } from "./model-instances.ts";
import { MODEL_VERTEX_LAYOUT, UnitModels } from "./models.ts";
import { OrdersGpu } from "./orders.ts";
import { PiecePalette } from "./palette.ts";
import { PREMULTIPLIED_BLEND, renderPipeline } from "./pipeline.ts";
import { rangeRingsPass } from "./range-rings.ts";
import { RefractionCopy } from "./refraction.ts";
import { selectionPass } from "./selection.ts";
import { Shots } from "./shots.ts";
import { SkyGpu } from "./sky.ts";
import { TerrainHeightsGpu } from "./terrain-heights.ts";
import { ViewGpu } from "./view.ts";

export const DEPTH_FORMAT: GPUTextureFormat = "depth24plus";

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
  private readonly builds: InstancedPass;
  private readonly clouds: CloudGpu;
  private readonly orders: OrdersGpu;
  private readonly view: ViewGpu;
  private readonly selection: InstancedPass;
  private readonly ranges: InstancedPass;
  private readonly blobs: InstancedPass;
  readonly craters: CraterGpu;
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
  private readonly terrainPipeline: GPURenderPipeline;
  private readonly unitPipeline: GPURenderPipeline;
  private readonly waterPipeline: GPURenderPipeline;
  private readonly modelPipeline: GPURenderPipeline;
  private readonly ghostPipeline: GPURenderPipeline;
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

  // target: what every pipeline draws into (with multisampling or
  // without); frame: the frame these passes draw (its heightmap, terrain grid
  // and piece palette are fixed).
  constructor(device: GPUDevice, target: RenderTarget, frame: Frame, sizes: PassSizes) {
    this.device = device;
    this.view = new ViewGpu(device, sizes.gridCells);
    this.fog = new FogGpu(device, frame.view.gridWidth, frame.view.gridHeight);
    this.minimap = new MinimapGpu(device, target);
    this.uniformBuffer = gpuBuffer(device, UNIFORM_FLOATS * 4, GPUBufferUsage.UNIFORM);
    const storage = GPUBufferUsage.STORAGE;
    this.instances = new SlotBuffer(device, storage, INSTANCE_FLOATS * 4);
    this.bars = new SlotBuffer(device, storage, BAR_FLOATS * 4);
    this.terrainHeights = new TerrainHeightsGpu(device, frame);
    this.heightBuffer = this.terrainHeights.heights;
    this.drawnTiles = gpuBuffer(device, frame.terrainLod.words.byteLength, GPUBufferUsage.STORAGE);
    this.groundNormalView = this.terrainHeights.normals.createView();
    this.edge = new EdgeGpu(device, target, {
      uniforms: this.uniformBuffer,
      heights: this.heightBuffer,
      normals: this.groundNormalView,
    });
    this.sky = new SkyGpu(device, target, this.uniformBuffer);
    this.teamBuffer = gpuBuffer(device, MAX_TEAMS * 16, GPUBufferUsage.STORAGE);
    this.defBuffer = gpuBuffer(device, 16, GPUBufferUsage.STORAGE);
    this.terrainPipeline = pipeline(device, target, TERRAIN_SHADER);
    this.unitPipeline = pipeline(device, target, UNIT_SHADER);
    this.waterPipeline = premultipliedPipeline(device, target, WATER_SHADER);
    const modelLayouts = modelBindGroupLayouts(device);
    this.modelPipeline = modelPipeline(device, target, modelLayouts, { features: false });
    this.ghostPipeline = modelPipeline(device, target, modelLayouts, {
      features: false,
      ghost: true,
    });
    this.models = new UnitModels(device, modelLayouts[1]);
    this.barPipeline = overlayPipeline(device, target, BAR_SHADER);
    this.barBindGroup = this.makeBarBindGroup();
    this.builds = buildPass(device, target, this.uniformBuffer, this.teamBuffer);
    this.clouds = new CloudGpu(device, target, this.uniformBuffer, this.heightBuffer);
    this.orders = new OrdersGpu(device, target, this.uniformBuffer);
    this.icons = new IconGpu(device, target, this.uniformBuffer, this.teamBuffer);
    this.selection = selectionPass(device, target, {
      uniforms: this.uniformBuffer,
      heights: this.heightBuffer,
      teams: this.teamBuffer,
    });
    this.ranges = rangeRingsPass(device, target, {
      uniforms: this.uniformBuffer,
      heights: this.heightBuffer,
    });
    this.blobs = blobShadowPass(device, target, {
      uniforms: this.uniformBuffer,
      heights: this.heightBuffer,
    });
    this.craters = new CraterGpu(device, target, {
      uniforms: this.uniformBuffer,
      heights: this.heightBuffer,
    });
    this.palette = new PiecePalette(device, frame.palette);
    this.shots = new Shots(
      device,
      this.uniformBuffer,
      {
        projectile: premultipliedPipeline(device, target, PROJECTILE_SHADER),
        effect: premultipliedPipeline(device, target, EFFECT_SHADER),
        trail: premultipliedPipeline(device, target, TRAIL_SHADER),
      },
      this.view.buffer,
    );
    this.sampler = linearSampler(device, "clamp-to-edge", 1);
    this.repeatSampler = linearSampler(device, "repeat", 4);
    this.mapTexture = placeholderTexture(device);
    this.ground = new GroundGpu(device);
    this.waves = uploadTexture(device, waveTexture());
    this.waveSampler = linearSampler(device, "repeat", 1);
    this.terrainBindGroups = this.makeTerrainBindGroups();
    this.bindMapTexture();
    this.unitBindGroup = this.makeUnitBindGroup();
    this.refraction = new RefractionCopy(device, target);
    this.waterBindGroup = this.makeWaterBindGroup();
    const modelInputs = {
      uniforms: this.uniformBuffer,
      teams: this.teamBuffer,
      palette: this.palette,
    };
    this.modelInstances = new ModelInstances(device, this.modelPipeline, modelInputs);
    this.projectileModelInstances = new ModelInstances(device, this.modelPipeline, modelInputs);
    this.ghostInstances = new ModelInstances(device, this.ghostPipeline, modelInputs);
    this.features = sizes.features
      ? new FeatureGpu(device, target, modelLayouts, modelInputs)
      : null;
    this.patches = terrainPatches();
    this.patchIndices = gpuBuffer(device, this.patches.indices.byteLength, GPUBufferUsage.INDEX);
    device.queue.writeBuffer(this.patchIndices, 0, this.patches.indices);
  }

  // Draws the terrain with this texture from now on.
  setMapTexture(texture: MapTexture): void {
    const gpu = uploadTexture(this.device, texture);
    this.mapTexture.destroy();
    this.mapTexture = gpu;
    this.terrainBindGroups = this.makeTerrainBindGroups();
    this.bindMapTexture();
  }

  // Draws the ground with these textures (or none: the minimap alone) from now on.
  setGround(ground: GroundTextures | null): void {
    this.ground.set(ground);
    this.terrainBindGroups = this.makeTerrainBindGroups();
  }

  // The quality settings' samplers: anisotropy.
  setQuality(quality: Quality): void {
    this.sampler = linearSampler(this.device, "clamp-to-edge", quality.tileAnisotropy);
    this.repeatSampler = linearSampler(this.device, "repeat", quality.tileAnisotropy);
    this.terrainBindGroups = this.makeTerrainBindGroups();
    this.bindMapTexture();
    this.models.setAnisotropy(quality.modelAnisotropy);
    this.refracting = quality.effects.waterRefraction;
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
    this.terrainHeights.update(frame.terrain);
    const lod = frame.terrainLod;
    this.device.queue.writeBuffer(this.drawnTiles, 0, lod.words, 0, lod.count * TILE_WORDS);
    this.uploadTables(frame.tables);
    const replaced = this.palette.upload();
    if (replaced) {
      for (const set of this.modelSets()) set.rebind();
      this.features?.rebind();
    }
    this.view.upload(frame.view);
    this.fog.fold(frame);
    this.minimap.upload(frame.minimap, frame.shapes);
    this.device.queue.writeBuffer(this.uniformBuffer, 0, frame.uniforms.data);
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
    }
    this.icons.upload(units);
    this.selection.upload(frame.rings.data, frame.rings.count);
    this.ranges.upload(frame.ranges.data, frame.ranges.count);
    this.blobs.upload(frame.blobs.data, frame.blobs.count);
    this.builds.upload(frame.streams.data, frame.streams.count);
    this.orders.upload(frame.orders);
    this.shots.upload(frame.projectiles, frame.effects, frame.trails);
    this.clouds.upload(frame.clouds);
    this.craters.upload(frame.craters);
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
      this.builds,
      this.icons,
      this.selection,
      this.ranges,
      this.blobs,
      this.craters,
      this.shots,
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

  /** What is drawn before the water (the refraction copy is made of it). */
  drawBelow(pass: GPURenderPassEncoder, frame: Frame): void {
    const { units } = frame;
    this.drawTerrain(pass, frame.terrainLod);
    if (frame.mapEdge) this.edge.draw(pass);
    if (frame.uniforms.hasPlane) this.sky.draw(pass);
    if (frame.showCraters) this.craters.draw(pass);
    this.features?.draw(pass, frame.features, this.models);
    this.selection.draw(pass);
    this.ranges.draw(pass);
    this.blobs.draw(pass);
    this.modelInstances.draw(pass, this.models, units.ranges, units.rangeCount);
    const shells = frame.projectileModels; // drawn as their weapon's model
    this.projectileModelInstances.draw(pass, this.models, shells.ranges, shells.rangeCount);
    if (units.otherCount > 0) {
      pass.setPipeline(this.unitPipeline);
      pass.setBindGroup(0, this.unitBindGroup);
      pass.draw(36, units.otherCount);
    }
  }

  /** The water and what is drawn over it. */
  drawAbove(pass: GPURenderPassEncoder, frame: Frame): void {
    const { units } = frame;
    if (frame.uniforms.hasWater) {
      pass.setPipeline(this.waterPipeline);
      pass.setBindGroup(0, this.waterBindGroup);
      pass.draw(6);
    }
    // Buildings being placed, over the water (a ghost on a shallow place is not refracted); not
    // in the classes pass, which picks what is there.
    if (frame.uniforms.mode !== Mode.Classes)
      this.ghostInstances.draw(pass, this.models, frame.ghosts.ranges, frame.ghosts.rangeCount);
    this.shots.draw(pass);
    this.clouds.draw(pass);
    this.builds.draw(pass);
    this.orders.draw(pass);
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
      ]);
    return [group(this.fog.buffers[0]), group(this.fog.buffers[1])];
  }

  // What reads the map's picture and its sampler: the minimap (also the fog and the team
  // colours) and the map beyond its edges.
  private bindMapTexture(): void {
    this.edge.bind(this.mapTexture.createView(), this.sampler);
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

// Opaque: depth tested and written.
function pipeline(
  device: GPUDevice,
  target: RenderTarget,
  code: string,
  constants: Record<string, number> = {},
): GPURenderPipeline {
  return renderPipeline(device, target, {
    code,
    depthCompare: "less",
    depthWrite: true,
    vertexConstants: constants,
    fragmentConstants: constants,
  });
}

// Premultiplied colour over what is behind: shots and effects glow (added to it,
// alpha 0), the water; class mode writes alpha 1 and so replaces. Depth
// tested, not written.
function premultipliedPipeline(
  device: GPUDevice,
  target: RenderTarget,
  code: string,
): GPURenderPipeline {
  return renderPipeline(device, target, { code, blend: PREMULTIPLIED_BLEND, depthCompare: "less" });
}

// The model pipelines' bind group layouts, shared by the unit and the feature
// pipeline so that the materials (group 1) work with both: group 0 uniforms
// and three storage buffers (instances, teams, pieces), group 1 two textures,
// a sampler and the normal map.
type ModelLayouts = [GPUBindGroupLayout, GPUBindGroupLayout];

function modelBindGroupLayouts(device: GPUDevice): ModelLayouts {
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const storage = (binding: number) => ({
    binding,
    visibility: both,
    buffer: { type: "read-only-storage" as const },
  });
  const frame = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: both, buffer: { type: "uniform" } },
      storage(1),
      storage(2),
      storage(3),
    ],
  });
  const material = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 4, visibility: both, buffer: { type: "uniform" } }, // the surface: also a tree's scale
    ],
  });
  return [frame, material];
}

// The colour of a ghost over what is there by its alpha (the engine's glBlendFunc), the picture's
// own alpha left alone.
const GHOST_BLEND: GPUBlendState = {
  color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
  alpha: { srcFactor: "zero", dstFactor: "one" },
};

// Models: vertex buffers, back faces culled (the engine draws S3O models with
// GL_BACK culling and counter-clockwise front faces), depth tested and written.
// With `features` the shader's FEATURES constant is set; with `ghost` GHOST is, and the model
// is blended over what is there (a building being placed).
function modelPipeline(
  device: GPUDevice,
  target: RenderTarget,
  layouts: ModelLayouts,
  { features, ghost = false }: { features: boolean; ghost?: boolean },
): GPURenderPipeline {
  const module = device.createShaderModule({ code: MODEL_SHADER });
  const constants = { FEATURES: features ? 1 : 0, GHOST: ghost ? 1 : 0 };
  const blend = ghost ? GHOST_BLEND : undefined;
  return device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
    vertex: { module, entryPoint: "vs", buffers: [MODEL_VERTEX_LAYOUT], constants },
    fragment: { module, entryPoint: "fs", targets: [{ format: target.format, blend }], constants },
    primitive: { topology: "triangle-list", cullMode: "back", frontFace: "ccw" },
    depthStencil: { format: target.depthFormat, depthWriteEnabled: true, depthCompare: "less" },
    multisample: { count: target.samples },
  });
}

// Drawn over everything (health bars): no depth test.
function overlayPipeline(device: GPUDevice, target: RenderTarget, code: string): GPURenderPipeline {
  return renderPipeline(device, target, { code, depthCompare: "always" });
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

  constructor(device: GPUDevice, target: RenderTarget, layouts: ModelLayouts, inputs: ModelInputs) {
    this.device = device;
    this.uniforms = inputs.uniforms;
    this.teams = inputs.teams;
    const models = modelPipeline(device, target, layouts, { features: true });
    this.modelInstances = new ModelInstances(device, models, inputs);
    this.shapeInstances = new SlotBuffer(device, GPUBufferUsage.STORAGE, INSTANCE_FLOATS * 4);
    this.defBuffer = gpuBuffer(device, 16, GPUBufferUsage.STORAGE);
    this.shapePipeline = pipeline(device, target, UNIT_SHADER, { FEATURES: 1 });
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

  // Binds the piece palette (rest poses) the feature models read again (it was replaced).
  rebind(): void {
    this.modelInstances.rebind();
  }

  upload(features: FeatureBatches): void {
    this.modelInstances.write(features.models, features.modelCount);
    this.shapeInstances.write(features.others, features.otherCount * INSTANCE_FLOATS);
  }

  draw(pass: GPURenderPassEncoder, features: FeatureBatches, models: UnitModels): void {
    this.modelInstances.draw(pass, models, features.ranges, features.rangeCount);
    if (features.otherCount > 0) {
      pass.setPipeline(this.shapePipeline);
      pass.setBindGroup(0, this.shapeGroup);
      pass.draw(36, features.otherCount);
    }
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
