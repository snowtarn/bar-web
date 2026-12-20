// The unit models on the GPU: one vertex and one index buffer per unit
// definition, textures shared by name (set again: replaced), and a material (bind group) per
// distinct textures and surface (feature-surface.ts: read from tex2, or BAR's
// fixed feature surface, a uniform the shader takes in tex2's place). Draws the model instances of a frame, one instanced draw per
// definition. Counts what it uploaded.
import {
  MATTE_SURFACE,
  MESH_VERTEX_FLOATS,
  type ModelMesh,
  type ModelStats,
  meshBytes,
  Surface,
  solidTexture,
  type TextureData,
  textureBytes,
} from "../../../scene/dist/index.js";
import { gpuBuffer } from "../backend/buffers.ts";
import { linearSampler, uploadTexture } from "../backend/textures.ts";

// What the engine uses when a texture cannot be loaded (S3OTextureHandler):
// tex1 red with a full team colour mask, tex2 no illumination, no reflection, opaque.
const MISSING_TEX1 = solidTexture([255, 0, 0, 255]);
const MISSING_TEX2 = solidTexture([0, 0, 0, 255]);
// No normal map: the surface's own normal (tangent space up).
const FLAT_NORMALS = solidTexture([128, 128, 255, 255]);

export const MODEL_VERTEX_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: MESH_VERTEX_FLOATS * 4,
  attributes: [
    { shaderLocation: 0, offset: 0, format: "float32x3" },
    { shaderLocation: 1, offset: 12, format: "float32x3" },
    { shaderLocation: 2, offset: 24, format: "float32x2" },
    { shaderLocation: 3, offset: 32, format: "uint32" }, // the vertex's piece
  ],
};

interface GpuModel {
  vertices: GPUBuffer;
  indices: GPUBuffer;
  indexFormat: GPUIndexFormat;
  indexCount: number;
  material: number;
}

interface MaterialKey {
  textures: (string | null)[];
  surface: Surface;
}

export class UnitModels {
  private readonly device: GPUDevice;
  private readonly layout: GPUBindGroupLayout;
  private sampler: GPUSampler;
  private readonly byDef: (GpuModel | undefined)[] = [];
  private readonly textures = new Map<string, { texture: GPUTexture; bytes: number }>();
  private readonly materials: GPUBindGroup[] = [];
  private readonly materialKeys: MaterialKey[] = [];
  private readonly materialIds = new Map<string, number>();
  private readonly missing: [GPUTexture, GPUTexture, GPUTexture];
  private readonly surfaces: GPUBuffer[]; // by Surface: (emission, metalness, roughness, 1 if used)
  readonly stats: ModelStats = {
    models: 0,
    textures: 0,
    materials: 0,
    modelBytes: 0,
    textureBytes: 0,
  };

  // layout: the model pipeline's group 1 (tex1, tex2, sampler, normal map, surface).
  constructor(device: GPUDevice, layout: GPUBindGroupLayout) {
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

  // A texture set again (the file after its preview) replaces the one before in every
  // material that names it.
  setTexture(key: string, texture: TextureData): void {
    const old = this.textures.get(key);
    const bytes = textureBytes(texture);
    this.textures.set(key, { texture: uploadTexture(this.device, texture), bytes });
    this.stats.textureBytes += bytes - (old?.bytes ?? 0);
    if (!old) {
      this.stats.textures++;
      return;
    }
    this.materialKeys.forEach((material, i) => {
      if (material.textures.includes(key)) this.materials[i] = this.materialGroup(material);
    });
    old.texture.destroy(); // once the work submitted with it is done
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
    const sixteen = mesh.indices instanceof Uint16Array;
    this.byDef[def] = {
      vertices: this.buffer(mesh.vertices, GPUBufferUsage.VERTEX),
      indices: this.buffer(mesh.indices, GPUBufferUsage.INDEX),
      indexFormat: sixteen ? "uint16" : "uint32",
      indexCount: mesh.indices.length,
      material,
    };
    this.stats.models++;
    this.stats.modelBytes += meshBytes(mesh);
  }

  has(def: number): boolean {
    return this.byDef[def] !== undefined;
  }

  // ranges: (definition, first instance, count) triples; the pipeline and group 0 are set.
  draw(pass: GPURenderPassEncoder, ranges: Uint32Array, rangeCount: number): void {
    let material = -1;
    for (let r = 0; r < rangeCount; r++) {
      const model = this.byDef[ranges[r * 3] as number];
      if (!model || model.indexCount === 0) continue;
      if (model.material !== material) {
        material = model.material;
        pass.setBindGroup(1, this.materials[material] as GPUBindGroup);
      }
      pass.setVertexBuffer(0, model.vertices);
      pass.setIndexBuffer(model.indices, model.indexFormat);
      pass.drawIndexed(model.indexCount, ranges[r * 3 + 2], 0, 0, ranges[r * 3 + 1]);
    }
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
