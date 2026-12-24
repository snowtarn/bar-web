// Where each matter of the ground lies (shaders/ground-matter-map.wgsl), as a texture of two layers over
// the map that the terrain reads (shaders/include/ground-matter.wgsl): drawn once a quality wants it, and
// again when the map's textures were replaced.
import type { Heightmap } from "../../../scene/dist/index.js";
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

export class GroundMatterMapGpu {
  view: GPUTextureView;
  private readonly device: GPUDevice;
  private readonly pipeline: GPURenderPipeline;
  private texture: GPUTexture;
  private wanted = false;
  private stale = true;

  constructor(device: GPUDevice, pipeline: GPURenderPipeline) {
    this.device = device;
    this.pipeline = pipeline;
    this.texture = this.make(1, 1); // bound until it is wanted
    this.view = this.texture.createView();
  }

  /** Makes room for the map's matters once `wanted`: a texel for each square, up to a limit. */
  want(wanted: boolean, { width, height }: Heightmap): void {
    if (!wanted || this.wanted) return;
    this.wanted = true;
    this.texture.destroy();
    this.texture = this.make(Math.min(width - 1, MOST_TEXELS), Math.min(height - 1, MOST_TEXELS));
    this.view = this.texture.createView();
  }

  /** What it is drawn from was replaced. */
  outdate(): void {
    this.stale = true;
  }

  /** Draws it from the shader's `resources`, if it is wanted and not current. */
  update(resources: () => readonly BindingResource[]): void {
    if (!this.wanted || !this.stale) return;
    this.stale = false;
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [0, 1].map((layer) => ({
        view: this.texture.createView({
          dimension: "2d",
          baseArrayLayer: layer,
          arrayLayerCount: 1,
        }),
        loadOp: "clear",
        storeOp: "store",
      })),
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bindGroup(this.device, this.pipeline, resources()));
    pass.draw(3);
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
