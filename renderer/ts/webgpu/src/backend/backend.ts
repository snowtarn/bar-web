// The WebGPU backend (the scene's Backend): the canvas's context, the frame's
// passes (passes/frame-passes.ts), the pass's attachments, readback and the GPU
// timer.
import type {
  Backend,
  BackendCaps,
  BackendFactory,
  DrawTarget,
  Frame,
  FrameSizes,
  FrameTimer,
  GroundTextures,
  LevelSink,
  Lost,
  ModelSink,
  ModelStats,
  PixelImage,
  Quality,
  TextureData,
} from "../../../scene/dist/index.js";
import { FramePasses } from "../passes/frame-passes.ts";
import type { Pipelines } from "../passes/pipelines.ts";
import { PassAttachments } from "./attachments.ts";
import type { LaterPipelines } from "./later-pipelines.ts";
import { copyOut } from "./readback.ts";
import type { RenderTarget } from "./render-target.ts";
import { type ResourceTracker, trackResources } from "./resource-tracker.ts";
import { GpuTimer } from "./timer.ts";

class Offscreen implements DrawTarget {
  readonly texture: GPUTexture;

  constructor(texture: GPUTexture) {
    this.texture = texture;
  }

  destroy(): void {
    this.texture.destroy();
  }
}

export class WebGpuBackend implements Backend {
  /** A pass was left out whose pipeline is still being made. */
  unfinished = false;
  readonly caps: BackendCaps;
  onLost: ((lost: Lost) => void) | null = null;
  private readonly device: GPUDevice; // makes the resources that dispose frees
  private readonly resources: ResourceTracker;
  private readonly canvas: HTMLCanvasElement;
  private readonly context: GPUCanvasContext;
  private readonly target: RenderTarget;
  private readonly later: LaterPipelines;
  private readonly passes: FramePasses;
  private readonly attachments: PassAttachments;
  private activeTimer: GpuTimer | null = null;
  private disposed = false;

  constructor(
    device: GPUDevice,
    canvas: HTMLCanvasElement,
    frame: Frame,
    sizes: FrameSizes,
    pipelines: Pipelines,
  ) {
    this.resources = trackResources(device);
    this.device = this.resources.device;
    this.canvas = canvas;
    this.target = pipelines.target;
    this.later = pipelines.later;
    this.caps = {
      name: "webgpu",
      bc: device.features.has("texture-compression-bc"),
      astc: device.features.has("texture-compression-astc"),
      etc2: device.features.has("texture-compression-etc2"),
      maxTextureSize: device.limits.maxTextureDimension2D,
      timestamps: device.features.has("timestamp-query"),
      samples: this.target.samples,
    };
    this.context = canvas.getContext("webgpu") as GPUCanvasContext;
    this.context.configure({
      device,
      format: this.target.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      alphaMode: "opaque",
    });
    this.passes = new FramePasses(this.device, pipelines, frame, sizes);
    this.attachments = new PassAttachments(this.device, this.target);
    // The device may outlive the backend: what it holds is a weak reference.
    const self = new WeakRef(this);
    void device.lost.then((info) => self.deref()?.lost(info));
  }

  get models(): ModelSink {
    return this.passes.models;
  }

  get levels(): LevelSink {
    return this.passes.models;
  }

  get modelStats(): ModelStats {
    return this.passes.models.stats;
  }

  get frameBufferBytes(): number {
    return this.passes.frameBytes;
  }

  get paletteBytes(): number {
    return this.passes.palette.bytes;
  }

  get paletteUploads(): { bytes: number; calls: number } {
    return { bytes: this.passes.palette.uploaded, calls: this.passes.palette.uploadCalls };
  }

  get groundBytes(): number {
    return this.passes.ground.bytes;
  }

  get showGround(): boolean {
    return this.passes.ground.enabled;
  }

  set showGround(on: boolean) {
    this.passes.ground.enabled = on;
  }

  setMapTexture(texture: TextureData): void {
    this.passes.setMapTexture(texture);
  }

  setGround(ground: GroundTextures | null): void {
    this.passes.setGround(ground);
  }

  setIconCell(cell: number, pixels: Uint8Array): void {
    this.passes.icons.setCell(cell, pixels);
  }

  setPlateAtlas(atlas: TextureData): void {
    this.passes.groundPlates.setAtlas(atlas);
  }

  setCraterAtlas(colour: TextureData, normals: TextureData): void {
    this.passes.craters.setAtlas(colour, normals);
  }

  setQuality(quality: Quality): void {
    this.passes.setQuality(quality);
  }

  resize(width: number, height: number): void {
    if (this.canvas.width === width && this.canvas.height === height) return;
    this.canvas.width = width;
    this.canvas.height = height;
  }

  upload(frame: Frame): void {
    this.passes.upload(frame);
  }

  render(frame: Frame, target?: DrawTarget): void {
    const texture = target instanceof Offscreen ? target.texture : this.canvasTexture();
    this.submit(frame, texture, false);
  }

  readback(frame: Frame): Promise<PixelImage> {
    if (this.later.all()) this.passes.upload(frame);
    const copy = this.submit(frame, this.canvasTexture(), true);
    return copy ? copy.read() : Promise.reject(new Error("no readback"));
  }

  offscreen(): DrawTarget {
    this.later.all(); // what is drawn there is compared and timed: it has everything
    const texture = this.device.createTexture({
      size: [this.canvas.width, this.canvas.height],
      format: this.target.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC, // copied for the water's refraction
    });
    return new Offscreen(texture);
  }

  idle(): Promise<void> {
    return this.device.queue.onSubmittedWorkDone();
  }

  timer(frames: number): FrameTimer | null {
    const timer = GpuTimer.create(this.device, frames * 4); // a frame is up to four passes: the shadow map, the light map, and two when the water refracts
    this.activeTimer = timer;
    if (!timer) return null;
    return {
      read: () => {
        if (this.activeTimer === timer) this.activeTimer = null;
        return timer.read();
      },
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.attachments.destroy();
    this.context.unconfigure();
    this.resources.destroyAll();
  }

  private canvasTexture(): GPUTexture {
    return this.context.getCurrentTexture();
  }

  private submit(frame: Frame, texture: GPUTexture, readback: boolean) {
    this.unfinished = this.later.waiting;
    const encoder = this.device.createCommandEncoder();
    const refraction = this.passes.refractionFor(frame, texture.width, texture.height);
    const maps = (frame.shadowMapSize > 0 ? 1 : 0) + (frame.lightMapSize > 0 ? 1 : 0);
    const timed = this.activeTimer?.next(maps + (refraction ? 2 : 1));
    this.drawShadows(encoder, frame, timed);
    if (frame.lightMapSize > 0) this.passes.drawLights(encoder, timed?.shift());
    if (refraction) this.drawSplit(encoder, frame, texture, refraction, timed);
    else this.drawWhole(encoder, frame, texture, timed);
    const copy = readback ? copyOut(this.device, encoder, texture) : null;
    this.device.queue.submit([encoder.finish()]);
    return copy;
  }

  // The shadow map the frame reads, if it has one; takes the first of the passes' timestamps.
  private drawShadows(
    encoder: GPUCommandEncoder,
    frame: Frame,
    timed: GPURenderPassTimestampWrites[] | undefined,
  ): void {
    const descriptor = this.passes.shadowPass(frame, timed?.[0]);
    if (!descriptor) return;
    timed?.shift();
    const pass = encoder.beginRenderPass(descriptor);
    this.passes.drawShadows(pass, frame);
    pass.end();
    this.passes.rangeShadows(encoder, frame);
  }

  // The frame in one pass.
  private drawWhole(
    encoder: GPUCommandEncoder,
    frame: Frame,
    texture: GPUTexture,
    timed: GPURenderPassTimestampWrites[] | undefined,
  ): void {
    this.attachments.single();
    const pass = encoder.beginRenderPass(this.attachments.into(texture, frame.clear, timed?.[0]));
    this.passes.draw(pass, frame);
    pass.end();
  }

  // The frame in two passes: what is below the water, copied into `refraction`
  // (resolved into it with multisampling), then the water and what is over it.
  private drawSplit(
    encoder: GPUCommandEncoder,
    frame: Frame,
    texture: GPUTexture,
    refraction: GPUTexture,
    timed: GPURenderPassTimestampWrites[] | undefined,
  ): void {
    const { below, above } = this.attachments.split(texture, frame.clear, refraction, timed);
    const first = encoder.beginRenderPass(below);
    this.passes.drawBelow(first, frame);
    first.end();
    if (this.target.samples === 1)
      encoder.copyTextureToTexture({ texture }, { texture: refraction }, [
        texture.width,
        texture.height,
      ]);
    const second = encoder.beginRenderPass(above);
    this.passes.drawAbove(second, frame);
    second.end();
  }

  private lost(info: GPUDeviceLostInfo): void {
    if (info.reason === "destroyed" && this.disposed) return;
    this.onLost?.({ reason: info.reason ?? "unknown", message: info.message });
  }
}

/** The factory a Viewer takes: a WebGPU backend drawing into `canvas` with `device`'s `pipelines`. */
export function webGpuBackend(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  pipelines: Pipelines,
): BackendFactory {
  return (frame, sizes) => new WebGpuBackend(device, canvas, frame, sizes, pipelines);
}
