// The render pass's attachments for a target texture: the colour (the target
// itself, or with multisampling a texture of its size resolved into it) and
// the depth buffer, both remade only when the target's size changes.
// A frame drawn in two passes (split: the water reads a copy of what was drawn
// before it) keeps both between the passes, so they are then not transient.
import type { Colour } from "../../../scene/dist/index.js";
import type { RenderTarget } from "./render-target.ts";

export class PassAttachments {
  readonly descriptor: GPURenderPassDescriptor;
  private readonly device: GPUDevice;
  private readonly target: RenderTarget;
  private readonly colour: GPURenderPassColorAttachment;
  private readonly depth: GPURenderPassDepthStencilAttachment;
  private depthTexture: GPUTexture | null = null;
  private depthView: GPUTextureView | null = null;
  private msaaTexture: GPUTexture | null = null; // drawn into, resolved into the target
  private msaaView: GPUTextureView | null = null;
  private kept = false; // the attachments outlive a pass (split)

  constructor(device: GPUDevice, target: RenderTarget) {
    this.device = device;
    this.target = target;
    this.colour = {
      view: undefined as unknown as GPUTextureView,
      clearValue: { r: 0, g: 0, b: 0, a: 1 },
      loadOp: "clear",
      storeOp: "store",
    };
    this.depth = {
      view: undefined as unknown as GPUTextureView,
      depthClearValue: 1,
      depthLoadOp: "clear",
      depthStoreOp: "discard",
    };
    this.descriptor = { colorAttachments: [this.colour], depthStencilAttachment: this.depth };
  }

  /** The descriptor for a pass into `texture`, cleared to `clear`. */
  into(
    texture: GPUTexture,
    clear: Colour,
    timestampWrites?: GPURenderPassTimestampWrites,
  ): GPURenderPassDescriptor {
    this.setColourViews(texture);
    this.colour.clearValue = clear;
    this.depth.view = this.depthViewOf(texture.width, texture.height);
    this.descriptor.timestampWrites = timestampWrites;
    return this.descriptor;
  }

  /**
   * The descriptors of a frame drawn in two passes into `texture`: the first
   * cleared to `clear` and kept, with multisampling resolved into `copy` (else the
   * caller copies the target into it), the second going on from it.
   */
  split(
    texture: GPUTexture,
    clear: Colour,
    copy: GPUTexture,
    timestampWrites?: GPURenderPassTimestampWrites[],
  ): { below: GPURenderPassDescriptor; above: GPURenderPassDescriptor } {
    this.keep(true);
    const whole = this.into(texture, clear);
    const colour = whole.colorAttachments[0] as GPURenderPassColorAttachment;
    const multisampled = this.target.samples > 1;
    const below: GPURenderPassDescriptor = {
      colorAttachments: [
        {
          ...colour,
          storeOp: "store",
          resolveTarget: multisampled ? copy.createView() : undefined,
        },
      ],
      depthStencilAttachment: { ...this.depth, depthStoreOp: "store" },
      timestampWrites: timestampWrites?.[0],
    };
    const above: GPURenderPassDescriptor = {
      colorAttachments: [{ ...colour, loadOp: "load" }],
      depthStencilAttachment: { ...this.depth, depthLoadOp: "load" },
      timestampWrites: timestampWrites?.[1],
    };
    return { below, above };
  }

  /** A frame drawn in one pass from now on (the attachments may be transient again). */
  single(): void {
    this.keep(false);
  }

  // Remakes the attachments when whether they outlive a pass changes.
  private keep(kept: boolean): void {
    if (kept === this.kept) return;
    this.kept = kept;
    this.destroy();
    this.depthTexture = null;
    this.msaaTexture = null;
  }

  destroy(): void {
    this.depthTexture?.destroy();
    this.msaaTexture?.destroy();
  }

  private setColourViews(target: GPUTexture): void {
    if (this.target.samples === 1) {
      this.colour.view = target.createView();
      return;
    }
    const t = this.msaaTexture;
    if (t === null || t.width !== target.width || t.height !== target.height) {
      t?.destroy();
      this.msaaTexture = this.attachment(target.width, target.height, this.target.format);
      this.msaaView = this.msaaTexture.createView();
    }
    this.colour.view = this.msaaView as GPUTextureView;
    this.colour.resolveTarget = target.createView();
    this.colour.storeOp = "discard";
  }

  private depthViewOf(width: number, height: number): GPUTextureView {
    const t = this.depthTexture;
    if (t === null || t.width !== width || t.height !== height) {
      t?.destroy();
      this.depthTexture = this.attachment(width, height, this.target.depthFormat);
      this.depthView = this.depthTexture.createView();
    }
    return this.depthView as GPUTextureView;
  }

  // A texture drawn into within one pass only (the depth buffer, the
  // multisampled colour): a transient one where the browser has them, which a
  // tiled GPU keeps in tile memory only (no GPU memory, no stores).
  private attachment(width: number, height: number, format: GPUTextureFormat): GPUTexture {
    const transient = !this.kept && "TRANSIENT_ATTACHMENT" in GPUTextureUsage;
    return this.device.createTexture({
      size: [width, height],
      format,
      sampleCount: this.target.samples,
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT | (transient ? GPUTextureUsage.TRANSIENT_ATTACHMENT : 0),
    });
  }
}
