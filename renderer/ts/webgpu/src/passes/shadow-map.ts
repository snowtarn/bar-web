// The shadow map: the depth of what the sun sees (scene's shadow-view.ts), which the
// ground and the models read (shaders/include/sunlight.wgsl), and the pass that draws it.

/** 16 bits: a third of an elmo with a view 20,000 elmos deep. */
export const SHADOW_FORMAT: GPUTextureFormat = "depth16unorm";

export class ShadowMap {
  view: GPUTextureView;
  readonly sampler: GPUSampler;
  private readonly device: GPUDevice;
  private texture: GPUTexture;

  constructor(device: GPUDevice) {
    this.device = device;
    this.sampler = device.createSampler({
      compare: "less-equal",
      magFilter: "linear",
      minFilter: "linear",
    });
    this.texture = this.make(1); // bound while no shadow map is drawn
    this.view = this.texture.createView();
  }

  get bytes(): number {
    return this.texture.width ** 2 * 2;
  }

  /** Room for a map `size` texels a side (0: none); true if the view was replaced. */
  fit(size: number): boolean {
    const side = Math.max(size, 1);
    if (side === this.texture.width) return false;
    this.texture.destroy();
    this.texture = this.make(side);
    this.view = this.texture.createView();
    return true;
  }

  /** The pass that draws the map, cleared first. */
  pass(timestampWrites?: GPURenderPassTimestampWrites): GPURenderPassDescriptor {
    return {
      colorAttachments: [],
      depthStencilAttachment: {
        view: this.view,
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "store",
      },
      timestampWrites,
    };
  }

  private make(side: number): GPUTexture {
    return this.device.createTexture({
      size: [side, side],
      format: SHADOW_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  }
}
