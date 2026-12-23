// A device's pipelines (passes/pipelines.ts), made side by side off the page's
// thread. A page starts them as soon as it has the device, while the recording or
// the engine still loads, and takes them when it makes its renderer. Made at once
// (createRenderPipeline) they would hold up the page's frames.
//
// One that fails is made again at once when it is taken, so that the device tells
// of its error (uncapturederror) to a page that listens by then, and what does not
// need it is still drawn.
import { fogFoldDescriptor } from "../passes/fog.ts";
import {
  type PipelineSpec,
  pipelineDescriptor,
  type ShaderModules,
  shaderModules,
} from "../passes/pipeline.ts";
import { type Pipelines, RENDER_PIPELINES, type RenderPipelines } from "../passes/pipelines.ts";
import { DEPTH_FORMAT, type RenderTarget } from "./render-target.ts";

/** The pipelines made ahead; null: it failed. */
interface MadeAhead {
  render: Map<string, GPURenderPipeline | null>;
  fogFold: GPUComputePipeline | null;
}

export class DevicePipelines {
  private readonly device: GPUDevice;
  private readonly format: GPUTextureFormat;
  private readonly bySamples = new Map<number, Promise<MadeAhead>>();

  /** format: the canvas's. */
  constructor(device: GPUDevice, format: GPUTextureFormat) {
    this.device = device;
    this.format = format;
  }

  /** Starts making the pipelines that draw with `samples` per pixel. */
  start(samples = 1): void {
    void this.ahead(samples);
  }

  /** The pipelines that draw with `samples` per pixel, once made (started now if they were not). */
  async take(samples = 1): Promise<Pipelines> {
    const ahead = await this.ahead(samples);
    return complete(this.device, this.target(samples), ahead);
  }

  private ahead(samples: number): Promise<MadeAhead> {
    const started = this.bySamples.get(samples) ?? makeAhead(this.device, this.target(samples));
    this.bySamples.set(samples, started);
    return started;
  }

  private target(samples: number): RenderTarget {
    return { format: this.format, depthFormat: DEPTH_FORMAT, samples };
  }
}

const SPECS: readonly [string, PipelineSpec][] = Object.entries(RENDER_PIPELINES);

async function makeAhead(device: GPUDevice, target: RenderTarget): Promise<MadeAhead> {
  const modules = shaderModules(device);
  device.pushErrorScope("validation"); // told of when the pipelines are taken
  const fogFold = orNull(() => device.createComputePipelineAsync(fogFoldDescriptor(modules)));
  const render = SPECS.map(([, spec]) =>
    orNull(() =>
      device.createRenderPipelineAsync(pipelineDescriptor(device, target, spec, modules)),
    ),
  );
  device.popErrorScope().catch(() => {}); // rejects on a lost device
  const made = await Promise.all(render);
  return {
    render: new Map(SPECS.map(([name], i) => [name, made[i] ?? null])),
    fogFold: await fogFold,
  };
}

async function orNull<T>(make: () => Promise<T>): Promise<T | null> {
  try {
    return await make();
  } catch {
    return null;
  }
}

function complete(device: GPUDevice, target: RenderTarget, ahead: MadeAhead): Pipelines {
  const modules: ShaderModules = shaderModules(device);
  const render = SPECS.map(([name, spec]) => [
    name,
    ahead.render.get(name) ??
      device.createRenderPipeline(pipelineDescriptor(device, target, spec, modules)),
  ]);
  return {
    target,
    render: Object.fromEntries(render) as RenderPipelines,
    fogFold: ahead.fogFold ?? device.createComputePipeline(fogFoldDescriptor(modules)),
  };
}
