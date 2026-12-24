// Where each matter of the ground lies (shaders/ground-matter-map.wgsl), as a texture of two layers over
// the map that the terrain reads (shaders/include/ground-matter.wgsl): drawn once a quality wants it,
// again when the map's textures were replaced, and in part where the ground's shape changed.
import type { Heightmap, TerrainRect } from "../../../scene/dist/index.js";
import { type BindingResource, bindGroup } from "../backend/bind-groups.ts";
import { GROUND_MATTER_MAP_SHADER } from "../shaders/wgsl.ts";
import type { PipelineSpec } from "./pipeline.ts";

const FORMAT: GPUTextureFormat = "rgba8unorm";
const MOST_TEXELS = 1024; // along a side

export const GROUND_MATTER_MAP_PIPELINE: PipelineSpec = {
  code: GROUND_MATTER_MAP_SHADER,
  colours: [FORMAT, FORMAT],
  depthCompare: "always",
};

interface Size {
  width: number;
  height: number;
}

/** Texels of the picture: the first along x and z, and how many. */
type Part = [x: number, z: number, width: number, height: number];

/** The texels that read the normals of the vertices in `rect` and around it. */
export function partOf(rect: TerrainRect, map: Size, texels: Size): Part {
  const [x, across] = along(rect.x1, rect.x2, texels.width / (map.width - 1), texels.width);
  const [z, down] = along(rect.z1, rect.z2, texels.height / (map.height - 1), texels.height);
  return [x, z, across, down];
}

function along(from: number, to: number, perSquare: number, texels: number): [number, number] {
  const first = Math.max(0, Math.floor((from - 2) * perSquare));
  const end = Math.min(texels, Math.ceil((to + 2) * perSquare));
  return [first, end - first];
}

export class GroundMatterMapGpu {
  view: GPUTextureView;
  private readonly device: GPUDevice;
  private readonly pipeline: GPURenderPipeline;
  private readonly map: Heightmap;
  private texture: GPUTexture;
  private wanted = false;
  private stale = true;

  constructor(device: GPUDevice, pipeline: GPURenderPipeline, map: Heightmap) {
    this.device = device;
    this.map = map;
    this.pipeline = pipeline;
    this.texture = this.make(1, 1); // bound until it is wanted
    this.view = this.texture.createView();
  }

  /** Makes room for the map's matters once `wanted`: a texel for each square, up to a limit. */
  want(wanted: boolean): void {
    if (!wanted || this.wanted) return;
    const { width, height } = this.map;
    this.wanted = true;
    this.texture.destroy();
    this.texture = this.make(Math.min(width - 1, MOST_TEXELS), Math.min(height - 1, MOST_TEXELS));
    this.view = this.texture.createView();
  }

  /** What it is drawn from was replaced. */
  outdate(): void {
    this.stale = true;
  }

  /** Draws from the shader's `resources` what is wanted and not current: `reshaped` is where the ground's shape changed. */
  update(reshaped: readonly TerrainRect[], resources: () => readonly BindingResource[]): void {
    if (!this.wanted || !(this.stale || reshaped.length > 0)) return;
    const { width, height } = this.texture;
    const parts: Part[] = this.stale
      ? [[0, 0, width, height]]
      : reshaped.map((rect) => partOf(rect, this.map, { width, height }));
    this.stale = false;
    this.draw(parts, resources());
  }

  private draw(parts: readonly Part[], resources: readonly BindingResource[]): void {
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [0, 1].map((layer) => ({
        view: this.texture.createView({
          dimension: "2d",
          baseArrayLayer: layer,
          arrayLayerCount: 1,
        }),
        loadOp: "load",
        storeOp: "store",
      })),
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bindGroup(this.device, this.pipeline, resources));
    for (const part of parts) {
      pass.setScissorRect(...part);
      pass.draw(3);
    }
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  private make(width: number, height: number): GPUTexture {
    return this.device.createTexture({
      size: [width, height, 2],
      format: FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  }
}
