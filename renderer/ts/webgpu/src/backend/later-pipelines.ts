// The pipelines that the first picture does not need (passes/pipelines.ts LATER_PIPELINES),
// made a set at a time once something wants to draw with it: all of them ahead would hold up
// the first picture. The sets are made one after another, each a few pipelines at a time with a frame
// of the page before them: a browser may draw nothing while it makes some (Firefox, Safari), and
// Safari hands over none before all that were asked for together are made.
//
// A pass whose pipeline is not made yet is left out, or draws with another one that gives the
// same picture. One that fails is made again at once, so that the device tells of its error
// (uncapturederror) to a page that listens by then, and its pass stays out.
import type { PipelineSpec } from "../passes/pipeline.ts";
import {
  LATER_PIPELINES,
  type LaterMade,
  type LaterName,
  type LaterSet,
} from "../passes/pipelines.ts";
import type { PipelineMaker } from "./pipeline-maker.ts";

const SPECS = Object.assign({}, ...Object.values(LATER_PIPELINES)) as Record<
  LaterName,
  PipelineSpec
>;

/** Pipelines made side by side at first: twice as many after each group that took longer than SLOW_MS,
 * as on a GPU so busy that waiting for its turn is most of the time. */
const GROUP = 2;
const SLOW_MS = 1000;

/** Time for the page to give the GPU a frame. */
export const FRAME_MS = 34;
/** The longest wait for the GPU to finish its frames: a busy one always has more. */
const FRAMES_MS = 500;

const namesOf = (set: LaterSet) => Object.keys(LATER_PIPELINES[set]) as LaterName[];

export class LaterPipelines {
  /** What is made so far: read it at each draw. */
  readonly made: LaterMade;
  private readonly maker: PipelineMaker;
  private readonly wanted = new Map<LaterSet, Promise<void>>();
  private readonly missing = new Set<LaterName>(); // wanted, neither made nor failed
  private last: Promise<unknown>;
  private readonly untold: LaterName[] = []; // failed before a renderer took these
  private taken = false;
  private group = GROUP;

  /** first: what comes before any of these, the first pipelines among it. */
  constructor(maker: PipelineMaker, first: Promise<unknown>) {
    this.maker = maker;
    this.last = first;
    this.made = Object.fromEntries(Object.keys(SPECS).map((name) => [name, null])) as LaterMade;
  }

  /** Whether one that is wanted is still to be made. */
  get waiting(): boolean {
    return this.missing.size > 0;
  }

  /** Makes a set, after those wanted before it; rejects if one of its pipelines failed. */
  want(set: LaterSet): Promise<void> {
    const wanted = this.wanted.get(set) ?? this.start(set);
    this.wanted.set(set, wanted);
    return wanted;
  }

  /** A renderer takes these: the page listens to the device's errors from now on. */
  take(): this {
    this.taken = true;
    for (const name of this.untold.splice(0)) this.maker.atOnce(SPECS[name]);
    return this;
  }

  /** Makes the wanted ones that are missing at once, for a picture that must have everything; whether there were any. */
  all(): boolean {
    const missing = [...this.missing];
    for (const name of missing) this.settle(name, this.maker.atOnce(SPECS[name]));
    return missing.length > 0;
  }

  private start(set: LaterSet): Promise<void> {
    const names = namesOf(set);
    for (const name of names) this.missing.add(name);
    const made = this.last.then(() => this.makeSet(names));
    this.last = made.catch(() => {});
    return made;
  }

  private async makeSet(names: readonly LaterName[]): Promise<void> {
    for (let rest = names; rest.length > 0; ) {
      const group = rest.slice(0, this.group);
      rest = rest.slice(group.length);
      await this.makeGroup(group);
    }
    const failed = names.filter((name) => !this.made[name]);
    if (failed.length > 0) throw new Error(`pipelines failed: ${failed.join(", ")}`);
  }

  private async makeGroup(names: readonly LaterName[]): Promise<void> {
    const missing = () => names.filter((name) => this.missing.has(name));
    if (missing().length === 0) return; // made at once meanwhile
    await frameBetween(this.maker.device);
    const started = performance.now();
    await Promise.all(missing().map((name) => this.make(name)));
    if (performance.now() - started > SLOW_MS) this.group *= 2;
  }

  private async make(name: LaterName): Promise<void> {
    const pipeline = await this.maker.ahead(SPECS[name]);
    if (!this.missing.has(name)) return; // made at once meanwhile
    this.settle(name, pipeline);
    if (!pipeline) this.tell(name);
  }

  private tell(name: LaterName): void {
    if (this.taken) this.maker.atOnce(SPECS[name]);
    else this.untold.push(name);
  }

  private settle(name: LaterName, pipeline: GPURenderPipeline | null): void {
    this.made[name] = pipeline;
    this.missing.delete(name);
  }
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Not an animation frame: a hidden page has none.
async function frameBetween({ queue }: GPUDevice): Promise<void> {
  await pause(FRAME_MS);
  const drawn = queue.onSubmittedWorkDone().catch(() => {}); // a lost device
  await Promise.race([drawn, pause(FRAMES_MS)]);
}
