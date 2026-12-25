// Makes render pipelines for a device and a target, off the page's thread or at once.
import {
  type PipelineSpec,
  pipelineDescriptor,
  type ShaderModules,
  shaderModules,
} from "../passes/pipeline.ts";
import type { RenderTarget } from "./render-target.ts";

export class PipelineMaker {
  readonly device: GPUDevice;
  readonly target: RenderTarget;
  /** Of the pipelines made ahead: one module for all of the same shader. */
  readonly modules: ShaderModules;

  constructor(device: GPUDevice, target: RenderTarget) {
    this.device = device;
    this.target = target;
    this.modules = shaderModules(device);
  }

  /** Off the page's thread; null: it failed, which the device does not tell of. */
  ahead(spec: PipelineSpec): Promise<GPURenderPipeline | null> {
    return this.quietly(() =>
      this.device.createRenderPipelineAsync(this.descriptor(spec, this.modules)),
    );
  }

  /** `make`'s pipeline, or null when it failed, with nothing told by the device. */
  async quietly<T>(make: () => Promise<T>): Promise<T | null> {
    const { device } = this;
    device.pushErrorScope("validation"); // the modules' and layouts' own errors
    const made = orNull(make);
    device.popErrorScope().catch(() => {}); // rejects on a lost device
    return made;
  }

  /** At once, with new modules: the device tells of what is wrong (uncapturederror). */
  atOnce(spec: PipelineSpec, modules = shaderModules(this.device)): GPURenderPipeline {
    return this.device.createRenderPipeline(this.descriptor(spec, modules));
  }

  private descriptor(spec: PipelineSpec, modules: ShaderModules): GPURenderPipelineDescriptor {
    return pipelineDescriptor(this.device, this.target, spec, modules);
  }
}

async function orNull<T>(make: () => Promise<T>): Promise<T | null> {
  try {
    return await make();
  } catch {
    return null;
  }
}
