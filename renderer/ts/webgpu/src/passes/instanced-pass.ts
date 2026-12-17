// A pass that draws a few vertices per instance made in its vertex shader, its
// instances from one storage buffer that grows with the frame's array (blob
// shadows, selection rings, nano streams, icons): the pipeline, the buffer, and
// group 0, made again when the buffer is replaced.
import { slotsOf } from "../../../scene/dist/index.js";
import { type BindingResource, bindGroup } from "../backend/bind-groups.ts";
import type { RenderTarget } from "../backend/render-target.ts";
import { SlotBuffer } from "../backend/slots.ts";
import { type PipelineSpec, renderPipeline } from "./pipeline.ts";

export interface InstancedPassSpec extends PipelineSpec {
  /** Floats an instance takes. */
  floats: number;
  /** Vertices drawn per instance. */
  vertices: number;
  /** Instances drawn per uploaded instance (default 1). */
  instancesPer?: number;
  /** Group 0's resources by binding, the instance buffer among them (null: none at that binding). */
  resources: (instances: GPUBuffer) => readonly (BindingResource | null)[];
}

export class InstancedPass {
  private count = 0;
  private readonly device: GPUDevice;
  private readonly pipeline: GPURenderPipeline;
  private readonly instances: SlotBuffer;
  private readonly spec: InstancedPassSpec;
  private group: GPUBindGroup;

  constructor(device: GPUDevice, target: RenderTarget, spec: InstancedPassSpec) {
    this.device = device;
    this.spec = spec;
    this.instances = new SlotBuffer(device, GPUBufferUsage.STORAGE, spec.floats * 4);
    this.pipeline = renderPipeline(device, target, spec);
    this.group = this.makeGroup();
  }

  get bytes(): number {
    return this.instances.bytes;
  }

  /** The frame's `count` instances, from the start of `data` (whose size the buffer follows). */
  upload(data: Float32Array, count: number): void {
    const { floats } = this.spec;
    if (this.instances.reserve(slotsOf(data, floats))) this.group = this.makeGroup();
    this.count = count;
    this.instances.write(data, count * floats);
  }

  /** Draws the instances uploaded last. */
  draw(pass: GPURenderPassEncoder): void {
    if (this.count === 0) return;
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(this.spec.vertices, this.count * (this.spec.instancesPer ?? 1));
  }

  private makeGroup(): GPUBindGroup {
    return bindGroup(this.device, this.pipeline, this.spec.resources(this.instances.buffer));
  }
}
