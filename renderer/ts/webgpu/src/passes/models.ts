// The unit models on the GPU: one vertex and one index buffer per unit
// definition, textures shared by name (set again: replaced), and a material (bind group) per
// distinct textures and surface (feature-surface.ts: read from tex2, or BAR's
// fixed feature surface, a uniform the shader takes in tex2's place). Draws the model instances of a frame, one instanced draw per
// definition and level of detail. Counts what it uploaded.
import {
  hasHoles,
  type InstanceRanges,
  type LevelMesh,
  type LevelSink,
  MATTE_SURFACE,
  MESH_VERTEX_FLOATS,
  type ModelMesh,
  type ModelStats,
  meshBytes,
  OWN_MODEL,
  Surface,
  solidTexture,
  type TextureData,
  textureBytes,
} from "../../../scene/dist/index.js";
import { gpuBuffer } from "../backend/buffers.ts";
import { linearSampler, uploadTexture } from "../backend/textures.ts";
import { MODEL_SHADER } from "../shaders/wgsl.ts";
import { type MaterialKey, materialsNaming } from "./material-keys.ts";
import type { PipelineSpec } from "./pipeline.ts";
import { SHADOW_FORMAT } from "./shadow-map.ts";

// What the engine uses when a texture cannot be loaded (S3OTextureHandler):
// tex1 red with a full team colour mask, tex2 no illumination, no reflection, opaque.
const MISSING_TEX1 = solidTexture([255, 0, 0, 255]);
const MISSING_TEX2 = solidTexture([0, 0, 0, 255]);
// No normal map: the surface's own normal (tangent space up).
const FLAT_NORMALS = solidTexture([128, 128, 255, 255]);

const MODEL_VERTEX_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: MESH_VERTEX_FLOATS * 4,
  attributes: [
    { shaderLocation: 0, offset: 0, format: "float32x3" },
    { shaderLocation: 1, offset: 12, format: "float32x3" },
    { shaderLocation: 2, offset: 24, format: "float32x2" },
    { shaderLocation: 3, offset: 32, format: "uint32" }, // the vertex's piece
  ],
};

// The bind groups of the model pipelines: group 0 uniforms and three storage buffers
// (instances, teams, pieces), then the shadow map, the light map, the hills' shade, the map's picture and the units' noise but in the pipelines that
// draw the shadow map; group 1, the same in all so that the materials work with each, two textures, a
// sampler, the normal map and the surface.
function modelGroups(readsShadows: boolean): GPUBindGroupLayoutDescriptor[] {
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const storage = (binding: number) => ({
    binding,
    visibility: both,
    buffer: { type: "read-only-storage" as const },
  });
  const texture = (binding: number) => ({
    binding,
    visibility: GPUShaderStage.FRAGMENT,
    texture: { sampleType: "float" as const },
  });
  const frame = [
    { binding: 0, visibility: both, buffer: { type: "uniform" as const } },
    storage(1),
    storage(2),
    storage(3),
    ...(readsShadows ? [...shadowMapEntries(), ...lightMapEntries(), ...groundEntries()] : []),
  ];
  const material = [
    texture(0),
    texture(1),
    {
      binding: 2,
      visibility: GPUShaderStage.FRAGMENT,
      sampler: { type: "filtering" as const },
    },
    texture(3),
    { binding: 4, visibility: both, buffer: { type: "uniform" as const } }, // the surface: also a tree's scale
  ];
  return [{ entries: frame }, { entries: material }];
}

function lightMapEntries(): GPUBindGroupLayoutEntry[] {
  const visibility = GPUShaderStage.FRAGMENT;
  return [
    { binding: 6, visibility, texture: { sampleType: "float" } },
    { binding: 7, visibility, texture: { sampleType: "float" } },
    { binding: 8, visibility, sampler: { type: "filtering" } },
  ];
}

// The hills' shade, the map's picture and the noise that units differ by.
function groundEntries(): GPUBindGroupLayoutEntry[] {
  const visibility = GPUShaderStage.FRAGMENT;
  return [
    { binding: 9, visibility, texture: { sampleType: "float" } },
    { binding: 10, visibility, texture: { sampleType: "float" } },
    { binding: 11, visibility, texture: { sampleType: "float", viewDimension: "3d" } },
    { binding: 12, visibility, sampler: { type: "filtering" } },
  ];
}

function shadowMapEntries(): GPUBindGroupLayoutEntry[] {
  const visibility = GPUShaderStage.FRAGMENT;
  return [
    { binding: 4, visibility, texture: { sampleType: "depth" } },
    { binding: 5, visibility, sampler: { type: "comparison" } },
    { binding: 13, visibility, texture: { sampleType: "unfilterable-float" } },
  ];
}

// The colour of a ghost over what is there by its alpha (the engine's glBlendFunc), the picture's
// own alpha left alone.
const GHOST_BLEND: GPUBlendState = {
  color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
  alpha: { srcFactor: "zero", dstFactor: "one" },
};

// Vertex buffers, back faces culled (the engine draws S3O models with GL_BACK culling and
// counter-clockwise front faces), depth tested and written.
const MODELS: PipelineSpec = {
  code: MODEL_SHADER,
  depthCompare: "less",
  depthWrite: true,
  constants: { FEATURES: 0, GHOST: 0 },
  vertexBuffers: [MODEL_VERTEX_LAYOUT],
  cullMode: "back",
  groups: () => modelGroups(true),
};

// The models as the sun sees them, into the shadow map.
const SHADOWS: PipelineSpec = {
  ...MODELS,
  depthOnly: SHADOW_FORMAT,
  vertexEntry: "vsShadow",
  fragmentEntry: "fsShadow",
  groups: () => modelGroups(false),
};

export const MODEL_PIPELINES = {
  models: MODELS,
  featureModels: { ...MODELS, constants: { FEATURES: 1, GHOST: 0 } },
  modelShadows: SHADOWS,
  featureShadows: { ...SHADOWS, constants: { FEATURES: 1, GHOST: 0 } },
  /** Blended over what is there: a building being placed. */
  ghosts: { ...MODELS, constants: { FEATURES: 0, GHOST: 1 }, blend: GHOST_BLEND },
} satisfies Record<string, PipelineSpec>;

/** Of models without holes that are wholly shown: the GPU shades only what is in front. */
export const WHOLE_MODEL_PIPELINES = {
  wholeModels: { ...MODELS, fragmentEntry: "fsWhole" },
  wholeModelShadows: { ...SHADOWS, vertexOnly: true },
} satisfies Record<string, PipelineSpec>;

/** The layouts of the model pipelines' groups: bind groups can be made before the pipelines are. */
export interface ModelLayouts {
  /** Group 0. */
  seen: GPUBindGroupLayout;
  /** Group 0 of the pipelines that draw the shadow map. */
  casting: GPUBindGroupLayout;
  /** Group 1. */
  material: GPUBindGroupLayout;
}

export function modelLayouts(device: GPUDevice): ModelLayouts {
  const layouts = (readsShadows: boolean) =>
    modelGroups(readsShadows).map((group) => device.createBindGroupLayout(group));
  const [seen, material] = layouts(true) as [GPUBindGroupLayout, GPUBindGroupLayout];
  const [casting] = layouts(false) as [GPUBindGroupLayout];
  return { seen, casting, material };
}

/** The pipelines that models are drawn with; one group 0 serves both. */
export interface ModelPipelines {
  /** For any model. */
  any: GPURenderPipeline;
  /** For ranges of whole models without holes (null: they are drawn as any other). */
  whole: GPURenderPipeline | null;
}

interface GpuModel {
  vertices: GPUBuffer;
  indices: GPUBuffer;
  indexFormat: GPUIndexFormat;
  indexCount: number;
  material: number;
  bytes: number;
}

export class UnitModels implements LevelSink {
  /** Resolves once models can be drawn (scene's ModelSink). */
  readonly ready: () => Promise<void>;
  private readonly device: GPUDevice;
  private readonly layout: GPUBindGroupLayout;
  private sampler: GPUSampler;
  private readonly byDef: (GpuModel | undefined)[] = [];
  private readonly levels: (GpuModel | undefined)[][] = []; // by definition and level (from 1)
  private readonly textures = new Map<
    string,
    { texture: GPUTexture; bytes: number; holes: boolean }
  >();
  private readonly materials: GPUBindGroup[] = [];
  private readonly materialKeys: MaterialKey[] = [];
  private readonly materialIds = new Map<string, number>();
  private readonly missing: [GPUTexture, GPUTexture, GPUTexture];
  private readonly surfaces: GPUBuffer[]; // by Surface: (emission, metalness, roughness, 1 if used)
  readonly stats: ModelStats & { triangles: number } = {
    triangles: 0,
    models: 0,
    textures: 0,
    materials: 0,
    modelBytes: 0,
    textureBytes: 0,
  };

  // layout: the model pipeline's group 1 (tex1, tex2, sampler, normal map, surface).
  constructor(device: GPUDevice, layout: GPUBindGroupLayout, ready: () => Promise<void>) {
    this.ready = ready;
    this.device = device;
    this.layout = layout;
    this.sampler = linearSampler(device, "repeat", 4);
    this.missing = [
      uploadTexture(device, MISSING_TEX1),
      uploadTexture(device, MISSING_TEX2),
      uploadTexture(device, FLAT_NORMALS),
    ];
    this.surfaces = [
      surfaceBuffer(device, [0, 0, 0, 0]),
      surfaceBuffer(device, [...MATTE_SURFACE, 1]),
    ];
  }

  // A texture set takes the place of the stand-in, or of the one set before (the file after its
  // preview), in every material that names it.
  setTexture(key: string, texture: TextureData): void {
    const old = this.textures.get(key);
    const bytes = textureBytes(texture);
    this.textures.set(key, {
      texture: uploadTexture(this.device, texture),
      bytes,
      holes: hasHoles(texture),
    });
    this.stats.textureBytes += bytes - (old?.bytes ?? 0);
    if (!old) this.stats.textures++;
    for (const i of materialsNaming(this.materialKeys, key)) {
      this.materials[i] = this.materialGroup(this.materialKeys[i] as MaterialKey);
    }
    old?.texture.destroy(); // once the work submitted with it is done
  }

  // The material of textures by key (null, or not set yet: the engine's stand-in until
  // it is) and a surface; one per distinct set.
  material(
    tex1: string | null,
    tex2: string | null,
    normals: string | null = null,
    surface: Surface = Surface.textured,
  ): number {
    const key = `${tex1}\n${tex2}\n${normals}\n${surface}`;
    const known = this.materialIds.get(key);
    if (known !== undefined) return known;
    const material = { textures: [tex1, tex2, normals], surface };
    this.materials.push(this.materialGroup(material));
    this.materialKeys.push(material);
    this.materialIds.set(key, this.materials.length - 1);
    this.stats.materials++;
    return this.materials.length - 1;
  }

  // The textures sampled with this much anisotropic filtering from now on.
  setAnisotropy(maxAnisotropy: number): void {
    this.sampler = linearSampler(this.device, "repeat", maxAnisotropy);
    this.materialKeys.forEach((material, i) => {
      this.materials[i] = this.materialGroup(material);
    });
  }

  // tex1, tex2 and the normal map by key (the stand-in for each one missing), and the surface.
  private materialGroup({ textures, surface }: MaterialKey): GPUBindGroup {
    const view = (i: number) =>
      (
        this.textures.get(textures[i] ?? "")?.texture ?? (this.missing[i] as GPUTexture)
      ).createView();
    return this.device.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: view(0) },
        { binding: 1, resource: view(1) },
        { binding: 2, resource: this.sampler },
        { binding: 3, resource: view(2) },
        { binding: 4, resource: { buffer: this.surfaces[surface] as GPUBuffer } },
      ],
    });
  }

  setModel(def: number, mesh: ModelMesh, material: number): void {
    const known = this.byDef[def];
    if (known) {
      known.material = material;
      return;
    }
    this.byDef[def] = this.upload(mesh, material);
    this.stats.models++;
  }

  setLevel(def: number, level: number, mesh: LevelMesh, material: number): void {
    this.dropLevel(def, level);
    this.levels[def] ??= [];
    (this.levels[def] as GpuModel[])[level] = this.upload(mesh, material);
  }

  dropLevel(def: number, level: number): void {
    const known = this.levels[def]?.[level];
    if (!known) return;
    known.vertices.destroy(); // once the work submitted with them is done
    known.indices.destroy();
    this.stats.modelBytes -= known.bytes;
    (this.levels[def] as (GpuModel | undefined)[])[level] = undefined;
  }

  private upload(mesh: LevelMesh, material: number): GpuModel {
    const sixteen = mesh.indices instanceof Uint16Array;
    const bytes = meshBytes(mesh);
    this.stats.modelBytes += bytes;
    return {
      vertices: this.buffer(mesh.vertices, GPUBufferUsage.VERTEX),
      indices: this.buffer(mesh.indices, GPUBufferUsage.INDEX),
      indexFormat: sixteen ? "uint16" : "uint32",
      indexCount: mesh.indices.length,
      material,
      bytes,
    };
  }

  has(def: number): boolean {
    return this.byDef[def] !== undefined;
  }

  // Group 0 is set.
  draw(pass: GPURenderPassEncoder, drawn: InstanceRanges, { any, whole }: ModelPipelines): void {
    const { ranges, rangeCount, levels, partly } = drawn;
    let material = -1;
    let pipeline: GPURenderPipeline | null = null;
    for (let r = 0; r < rangeCount; r++) {
      const model = this.modelAt(ranges[r * 3] as number, levels?.[r] ?? OWN_MODEL);
      if (!model || model.indexCount === 0) continue;
      if (model.material !== material) {
        material = model.material;
        pass.setBindGroup(1, this.materials[material] as GPUBindGroup);
      }
      const next = whole && partly?.[r] === 0 && !this.hasHoles(material) ? whole : any;
      if (next !== pipeline) pass.setPipeline(next);
      pipeline = next;
      pass.setVertexBuffer(0, model.vertices);
      pass.setIndexBuffer(model.indices, model.indexFormat);
      const count = ranges[r * 3 + 2] as number;
      pass.drawIndexed(model.indexCount, count, 0, 0, ranges[r * 3 + 1]);
      this.stats.triangles += (count * model.indexCount) / 3;
    }
  }

  // Whether the second texture of a material has holes; the stand-in has none.
  private hasHoles(material: number): boolean {
    const [, tex2] = (this.materialKeys[material] as MaterialKey).textures;
    return this.textures.get(tex2 ?? "")?.holes ?? false;
  }

  private modelAt(def: number, level: number): GpuModel | undefined {
    return level === OWN_MODEL ? this.byDef[def] : this.levels[def]?.[level];
  }

  // A buffer with the data, its size padded to 4 bytes as writeBuffer needs.
  private buffer(data: Float32Array | Uint16Array | Uint32Array, usage: number): GPUBuffer {
    const size = Math.max(4, Math.ceil(data.byteLength / 4) * 4);
    const buffer = this.device.createBuffer({ size, usage, mappedAtCreation: true });
    new Uint8Array(buffer.getMappedRange()).set(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    );
    buffer.unmap();
    return buffer;
  }
}

function surfaceBuffer(device: GPUDevice, values: readonly number[]): GPUBuffer {
  const buffer = gpuBuffer(device, 16, GPUBufferUsage.UNIFORM);
  device.queue.writeBuffer(buffer, 0, Float32Array.from(values));
  return buffer;
}
