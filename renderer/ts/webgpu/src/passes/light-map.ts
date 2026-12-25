// The light map: the lights of shots, beams and explosions (scene's lights.ts) added up over the
// ground in view (shaders/light.wgsl), which the ground and the models read
// (shaders/include/lights-at.wgsl), and the pass that draws it.
import { type Frame, LIGHT_FLOATS } from "../../../scene/dist/index.js";
import type { BindingResource } from "../backend/bind-groups.ts";
import { linearSampler } from "../backend/textures.ts";
import { LIGHT_SHADER } from "../shaders/wgsl.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import type { PipelineSpec } from "./pipeline.ts";

const FORMAT: GPUTextureFormat = "rgba16float";
const TEXEL_BYTES = 2 * 8;

const SUM: GPUBlendComponent = { srcFactor: "one", dstFactor: "one" };

export const LIGHT_PIPELINE: PipelineSpec = {
  code: LIGHT_SHADER,
  colours: [FORMAT, FORMAT],
  blend: { color: SUM, alpha: SUM },
  depthCompare: "always",
};

export class LightMap {
  private readonly device: GPUDevice;
  private readonly sampler: GPUSampler;
  private readonly lights: LaterInstancedPass;
  private textures: GPUTexture[]; // the colours, and where the light is from
  private views: GPUTextureView[] = [];

  constructor(device: GPUDevice, pipeline: () => GPURenderPipeline | null, uniforms: GPUBuffer) {
    this.device = device;
    this.sampler = linearSampler(device, "clamp-to-edge", 1);
    this.lights = new LaterInstancedPass(device, pipeline, {
      floats: LIGHT_FLOATS,
      vertices: 6,
      resources: (instances) => [uniforms, instances],
    });
    this.textures = this.make(1); // bound until the first light
  }

  /** What a shader that reads the map binds. */
  get resources(): BindingResource[] {
    return [...this.views, this.sampler];
  }

  get bytes(): number {
    return this.lights.bytes + this.side ** 2 * TEXEL_BYTES;
  }

  /** The frame's lights, and room for its map (kept while there are none); true if the views were replaced. */
  upload({ lights, lightMapSize }: Frame): boolean {
    this.lights.upload(lights.data, lights.count);
    if (lightMapSize === 0 || lightMapSize === this.side) return false;
    for (const texture of this.textures) texture.destroy();
    this.textures = this.make(lightMapSize);
    return true;
  }

  /** Draws the map, cleared first. */
  draw(encoder: GPUCommandEncoder, timestampWrites?: GPURenderPassTimestampWrites): void {
    const pass = encoder.beginRenderPass({
      colorAttachments: this.views.map((view) => ({
        view,
        clearValue: [0, 0, 0, 0],
        loadOp: "clear",
        storeOp: "store",
      })),
      timestampWrites,
    });
    this.lights.draw(pass);
    pass.end();
  }

  private get side(): number {
    return (this.textures[0] as GPUTexture).width;
  }

  private make(side: number): GPUTexture[] {
    const texture = () =>
      this.device.createTexture({
        size: [side, side],
        format: FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
    const made = [texture(), texture()];
    this.views = made.map((t) => t.createView());
    return made;
  }
}
