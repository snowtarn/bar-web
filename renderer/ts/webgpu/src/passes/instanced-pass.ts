// A pass that draws a few vertices per instance made in its vertex shader, its
// instances from one storage buffer that grows with the frame's array (shadow
// shapes, selection rings, nano streams, icons): the pipeline, the buffer, and
// group 0, made again when the buffer is replaced.
import { slotsOf } from "../../../scene/dist/index.js";
import { type BindingResource, bindGroup } from "../backend/bind-groups.ts";
import { SlotBuffer } from "../backend/slots.ts";

export interface InstancedPassSpec {
  /** Floats an instance takes. */
  floats: number;
  /** Vertices drawn per instance. */
  vertices: number;
  /** Instances drawn per uploaded instance (default 1). */
  instancesPer?: number;
  /** Group 0's resources by binding, the instance buffer among them (null: none at that binding). */
  resources: (instances: GPUBuffer) => readonly (BindingResource | null)[];
}

/** An instanced pass whose pipeline is made later: it draws nothing until then. */
export class LaterInstancedPass {
  private pass: InstancedPass | null = null;
  private readonly make: () => InstancedPass | null;

  constructor(
    device: GPUDevice,
    pipeline: () => GPURenderPipeline | null,
    spec: InstancedPassSpec,
  ) {
    this.make = () => {
      const made = pipeline();
      return made && new InstancedPass(device, made, spec);
    };
  }

  get bytes(): number {
    return this.pass?.bytes ?? 0;
  }

  /** As InstancedPass.upload; false: nothing is kept yet, so that all of it is to be uploaded again. */
  upload(data: Float32Array, count: number, first = 0): boolean {
    this.pass ??= this.make();
    this.pass?.upload(data, count, first);
    return this.pass !== null;
  }

  draw(pass: GPURenderPassEncoder): void {
    this.pass?.draw(pass);
  }
}

export class InstancedPass {
  private count = 0;
  private readonly device: GPUDevice;
  private readonly pipeline: GPURenderPipeline;
  private readonly instances: SlotBuffer;
  private readonly spec: InstancedPassSpec;
  private group: GPUBindGroup;

  constructor(device: GPUDevice, pipeline: GPURenderPipeline, spec: InstancedPassSpec) {
    this.device = device;
    this.spec = spec;
    this.instances = new SlotBuffer(device, GPUBufferUsage.STORAGE, spec.floats * 4);
    this.pipeline = pipeline;
    this.group = this.makeGroup();
  }

  get bytes(): number {
    return this.instances.bytes;
  }

  /**
   * The frame's `count` instances, from the start of `data` (whose size the buffer follows);
   * those before `first` are in the buffer already.
   */
  upload(data: Float32Array, count: number, first = 0): void {
    const { floats } = this.spec;
    if (this.instances.reserve(slotsOf(data, floats))) this.group = this.makeGroup();
    this.count = count;
    this.instances.write(data, count * floats, first * floats);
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
