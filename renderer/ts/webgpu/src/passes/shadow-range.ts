// The least and greatest depth around each place of the shadow map (shaders/shadow-range.wgsl), and
// the two passes that find them. The ground and the models read it before the map itself.
import { SHADOW_TILE } from "../../../scene/dist/index.js";
import { type BindingResource, bindGroup } from "../backend/bind-groups.ts";
import { SHADOW_RANGE_SHADER } from "../shaders/wgsl.ts";
import type { PipelineSpec } from "./pipeline.ts";
import type { LaterMade } from "./pipelines.ts";

const FORMAT: GPUTextureFormat = "rg32float";
const TEXEL_BYTES = 8;

const RANGE: PipelineSpec = {
  code: SHADOW_RANGE_SHADER,
  colours: [FORMAT],
  depthCompare: "always",
};

export const SHADOW_RANGE_PIPELINES = {
  shadowTiles: { ...RANGE, fragmentEntry: "fsTile" },
  shadowRange: { ...RANGE, fragmentEntry: "fsAround" },
} satisfies Record<string, PipelineSpec>;

export class ShadowRange {
  view: GPUTextureView;
  private readonly device: GPUDevice;
  private readonly made: LaterMade;
  private readonly nearest: GPUSampler;
  private tiles: GPUTexture;
  private range: GPUTexture;

  constructor(device: GPUDevice, made: LaterMade) {
    this.device = device;
    this.made = made;
    this.nearest = device.createSampler();
    this.tiles = this.make(1);
    this.range = this.make(1); // bound while it is not drawn
    this.view = this.range.createView();
  }

  get bytes(): number {
    return 2 * this.range.width ** 2 * TEXEL_BYTES;
  }

  /** Room for that of a map `size` texels a side (0: none is drawn); true if the view was replaced. */
  fit(size: number): boolean {
    const side = Math.max(size / SHADOW_TILE, 1);
    if (side === this.range.width) return false;
    this.tiles.destroy();
    this.range.destroy();
    this.tiles = this.make(side);
    this.range = this.make(side);
    this.view = this.range.createView();
    return true;
  }

  /** Finds it for the map drawn; as in a map with nothing in it while the pipelines are not made. */
  draw(encoder: GPUCommandEncoder, map: GPUTextureView): void {
    const { shadowTiles, shadowRange } = this.made;
    if (!shadowTiles || !shadowRange) {
      clearedPass(encoder, this.view).end();
      return;
    }
    const tiles = this.tiles.createView();
    this.fill(encoder, tiles, shadowTiles, [map, this.nearest]);
    this.fill(encoder, this.view, shadowRange, [null, null, tiles]);
  }

  private fill(
    encoder: GPUCommandEncoder,
    view: GPUTextureView,
    pipeline: GPURenderPipeline,
    resources: (BindingResource | null)[],
  ): void {
    const pass = clearedPass(encoder, view);
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup(this.device, pipeline, resources));
    pass.draw(3);
    pass.end();
  }

  private make(side: number): GPUTexture {
    return this.device.createTexture({
      size: [side, side],
      format: FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  }
}

/** A pass into `view`, which is at first the greatest depth all over: nothing throws a shadow. */
function clearedPass(encoder: GPUCommandEncoder, view: GPUTextureView): GPURenderPassEncoder {
  return encoder.beginRenderPass({
    colorAttachments: [
      { view, clearValue: { r: 1, g: 1, b: 0, a: 1 }, loadOp: "clear", storeOp: "store" },
    ],
  });
}
