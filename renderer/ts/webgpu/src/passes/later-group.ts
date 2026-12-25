// A pipeline that is made later and its group 0. What the pass uploads goes to buffers of its own
// meanwhile, so that all of it is drawn once the pipeline is there.
import { type BindingResource, bindGroup } from "../backend/bind-groups.ts";

export class LaterGroup {
  private readonly device: GPUDevice;
  private readonly pipeline: () => GPURenderPipeline | null;
  private readonly resources: () => readonly BindingResource[];
  private group: GPUBindGroup | null = null;

  /** resources: group 0's, by binding, as they are when it is made. */
  constructor(
    device: GPUDevice,
    pipeline: () => GPURenderPipeline | null,
    resources: () => readonly BindingResource[],
  ) {
    this.device = device;
    this.pipeline = pipeline;
    this.resources = resources;
  }

  /** One of the resources was replaced. */
  outdate(): void {
    this.group = null;
  }

  /** Has `pass` draw with these; false: the pipeline is not made yet. */
  set(pass: GPURenderPassEncoder): boolean {
    const pipeline = this.pipeline();
    if (!pipeline) return false;
    this.group ??= bindGroup(this.device, pipeline, this.resources());
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.group);
    return true;
  }
}
