// Where each matter of the ground lies (shaders/ground-matter-map.wgsl), as a texture of two layers over
// the map that the terrain reads (shaders/include/ground-matter.wgsl): drawn once a quality wants it,
// again when the map's textures were replaced, and in part where the ground's shape changed.
import {
  type Heightmap,
  type MatterPart,
  matterMapSize,
  matterPart,
  type TerrainRect,
} from "../../../scene/dist/index.js";
import { type BindingResource, bindGroup } from "../backend/bind-groups.ts";
import { GROUND_MATTER_MAP_SHADER } from "../shaders/wgsl.ts";
import type { PipelineSpec } from "./pipeline.ts";

const FORMAT: GPUTextureFormat = "rgba8unorm";

export const GROUND_MATTER_MAP_PIPELINE: PipelineSpec = {
  code: GROUND_MATTER_MAP_SHADER,
  colours: [FORMAT, FORMAT],
  depthCompare: "always",
};

export class GroundMatterMapGpu {
  view: GPUTextureView;
  private readonly device: GPUDevice;
  private readonly pipeline: () => GPURenderPipeline | null;
  private readonly map: Heightmap;
  private texture: GPUTexture;
  private wanted = false;
  private stale = true;

  /** pipeline: null until it is made; what is wanted is drawn once it is. */
  constructor(device: GPUDevice, pipeline: () => GPURenderPipeline | null, map: Heightmap) {
    this.device = device;
    this.map = map;
    this.pipeline = pipeline;
    this.texture = this.make(1, 1); // bound until it is wanted
    this.view = this.texture.createView();
  }

  /** Makes room for the map's matters once `wanted`: a texel for each square, up to a limit. */
  want(wanted: boolean): void {
    if (!wanted || this.wanted) return;
    const { width, height } = matterMapSize(this.map);
    this.wanted = true;
    this.texture.destroy();
    this.texture = this.make(width, height);
    this.view = this.texture.createView();
  }

  /** What it is drawn from was replaced. */
  outdate(): void {
    this.stale = true;
  }

  /** Draws from the shader's `resources` what is wanted and not current: `reshaped` is where the ground's shape changed. */
  update(reshaped: readonly TerrainRect[], resources: () => readonly BindingResource[]): void {
    const pipeline = this.pipeline();
    if (!pipeline || !this.wanted || !(this.stale || reshaped.length > 0)) return;
    const { width, height } = this.texture;
    const parts: MatterPart[] = this.stale
      ? [[0, 0, width, height]]
      : reshaped.map((rect) => matterPart(rect, this.map, { width, height }));
    this.stale = false;
    this.draw(pipeline, parts, resources());
  }

  private draw(
    pipeline: GPURenderPipeline,
    parts: readonly MatterPart[],
    resources: readonly BindingResource[],
  ): void {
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
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup(this.device, pipeline, resources));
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
