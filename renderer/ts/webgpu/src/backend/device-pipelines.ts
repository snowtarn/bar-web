// A device's pipelines (passes/pipelines.ts), made off the page's thread: those of the
// first picture side by side, then the effects', then the other sets when they are wanted
// (later-pipelines.ts). A page starts them as soon as it has the device, while the recording or the
// engine still loads, and takes them when it makes its renderer. Made at once
// (createRenderPipeline) they would hold up the page's frames.
//
// One of the first that fails is made again at once when it is taken, so that the device tells
// of its error (uncapturederror) to a page that listens by then, and what does not
// need it is still drawn.
import { fogFoldDescriptor } from "../passes/fog.ts";
import { type PipelineSpec, shaderModules } from "../passes/pipeline.ts";
import {
  FIRST_PIPELINES,
  type FirstPipelines,
  type LaterSet,
  type Pipelines,
} from "../passes/pipelines.ts";
import { LaterPipelines } from "./later-pipelines.ts";
import { PipelineMaker } from "./pipeline-maker.ts";
import { DEPTH_FORMAT } from "./render-target.ts";

/** The first pipelines, made ahead; null: it failed. */
interface MadeAhead {
  render: (GPURenderPipeline | null)[]; // in SPECS' order
  fogFold: GPUComputePipeline | null;
}

/** The pipelines that draw with one number of samples per pixel. */
interface Started {
  maker: PipelineMaker;
  first: Promise<MadeAhead>;
  later: LaterPipelines;
}

export class DevicePipelines {
  private readonly device: GPUDevice;
  private readonly format: GPUTextureFormat;
  private readonly bySamples = new Map<number, Started>();

  /** format: the canvas's. */
  constructor(device: GPUDevice, format: GPUTextureFormat) {
    this.device = device;
    this.format = format;
  }

  /**
   * Starts making the pipelines that draw with `samples` per pixel, and after them the later
   * ones of `sets`, for a page whose first picture is still far off. A page whose first picture
   * waits for the pipelines gives `firstPicture`, which resolves once it is drawn: no later one
   * is made before.
   */
  start(samples = 1, sets: readonly LaterSet[] = [], firstPicture?: Promise<unknown>): void {
    const { later } = this.started(samples, firstPicture);
    for (const set of sets) later.want(set).catch(() => {}); // told to who wants them again
  }

  /** The pipelines that draw with `samples` per pixel, once the first are made (started now if they were not). */
  async take(samples = 1): Promise<Pipelines> {
    const { maker, first, later } = this.started(samples);
    return { target: maker.target, ...complete(maker, await first), later: later.take() };
  }

  private started(samples: number, firstPicture?: Promise<unknown>): Started {
    const started = this.bySamples.get(samples) ?? this.begin(samples, firstPicture);
    this.bySamples.set(samples, started);
    return started;
  }

  private begin(samples: number, firstPicture?: Promise<unknown>): Started {
    const target = { format: this.format, depthFormat: DEPTH_FORMAT, samples };
    const maker = new PipelineMaker(this.device, target);
    const first = makeAhead(maker);
    const later = new LaterPipelines(maker, Promise.all([first, firstPicture]));
    later.want("effects").catch(() => {}); // told of when they are taken
    return { maker, first, later };
  }
}

const SPECS: readonly [string, PipelineSpec][] = Object.entries(FIRST_PIPELINES);

async function makeAhead(maker: PipelineMaker): Promise<MadeAhead> {
  const fogFold = maker.quietly(() =>
    maker.device.createComputePipelineAsync(fogFoldDescriptor(maker.modules)),
  );
  const render = await Promise.all(SPECS.map(([, spec]) => maker.ahead(spec)));
  return { render, fogFold: await fogFold };
}

function complete(
  maker: PipelineMaker,
  ahead: MadeAhead,
): { render: FirstPipelines; fogFold: GPUComputePipeline } {
  const { device } = maker;
  const modules = shaderModules(device);
  const render = SPECS.map(([name, spec], i) => [
    name,
    ahead.render[i] ?? maker.atOnce(spec, modules),
  ]);
  return {
    render: Object.fromEntries(render) as FirstPipelines,
    fogFold: ahead.fogFold ?? device.createComputePipeline(fogFoldDescriptor(modules)),
  };
}
