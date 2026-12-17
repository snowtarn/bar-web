// GPU time of frames, from timestamp queries (the adapter's optional
// "timestamp-query" feature): a pair of queries per render pass (its beginning
// and its end; a pair spanning two passes is not filled in on every driver), a
// frame's time the sum of its passes', resolved and read back once at the end
// of a measurement. Chrome
// quantises timestamps (to 100 µs unless its developer features are on), so a
// single pass's time is coarse; the mean over many passes is not.

const MAX_QUERIES = 4096; // WebGPU's limit for one query set
const NS_PER_MS = 1e6;

export class GpuTimer {
  private readonly device: GPUDevice;
  private readonly querySet: GPUQuerySet;
  private readonly resolveBuffer: GPUBuffer;
  private readonly readBuffer: GPUBuffer;
  private readonly capacity: number; // passes
  private passes = 0;
  private readonly frames: number[] = []; // each frame's passes

  constructor(device: GPUDevice, passes: number) {
    this.device = device;
    this.capacity = Math.max(1, Math.min(passes, MAX_QUERIES / 2));
    const count = this.capacity * 2;
    this.querySet = device.createQuerySet({ type: "timestamp", count });
    this.resolveBuffer = device.createBuffer({
      size: count * 8,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    this.readBuffer = device.createBuffer({
      size: count * 8,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
  }

  /** A timer if the device was created with "timestamp-query", else null. */
  static create(device: GPUDevice, passes: number): GpuTimer | null {
    return device.features.has("timestamp-query") ? new GpuTimer(device, passes) : null;
  }

  /** The timestamp writes for the next frame's `passes`; undefined once the timer is full. */
  next(passes = 1): GPURenderPassTimestampWrites[] | undefined {
    if (this.passes + passes > this.capacity) return undefined;
    this.frames.push(passes);
    return Array.from({ length: passes }, () => this.pair(this.passes++ * 2));
  }

  private pair(at: number): GPURenderPassTimestampWrites {
    return { querySet: this.querySet, beginningOfPassWriteIndex: at, endOfPassWriteIndex: at + 1 };
  }

  /** Each timed frame's GPU time in ms (in order); the timer is then destroyed. */
  async read(): Promise<Float64Array> {
    const count = this.passes * 2;
    const encoder = this.device.createCommandEncoder();
    if (count > 0) {
      encoder.resolveQuerySet(this.querySet, 0, count, this.resolveBuffer, 0);
      encoder.copyBufferToBuffer(this.resolveBuffer, 0, this.readBuffer, 0, count * 8);
    }
    this.device.queue.submit([encoder.finish()]);
    await this.readBuffer.mapAsync(GPUMapMode.READ);
    const stamps = new BigUint64Array(this.readBuffer.getMappedRange().slice(0));
    this.destroy();
    return frameDurations(stamps, this.frames);
  }

  private destroy(): void {
    this.readBuffer.unmap();
    this.querySet.destroy();
    this.resolveBuffer.destroy();
    this.readBuffer.destroy();
  }
}

/**
 * Frame durations in ms from timestamp pairs (beginning, end) in ns, a frame
 * the sum of its `frames[i]` consecutive pairs; a frame with a pair the driver
 * did not fill in (an end not after its beginning) is left out.
 */
export function frameDurations(stamps: BigUint64Array, frames: readonly number[]): Float64Array {
  const out: number[] = [];
  let pair = 0;
  for (const passes of frames) {
    const ns = framePasses(stamps, pair, passes);
    if (ns !== null) out.push(ns / NS_PER_MS);
    pair += passes;
  }
  return Float64Array.from(out);
}

// The sum of `passes` pairs' durations from pair `first` in ns; null if one is unfilled.
function framePasses(stamps: BigUint64Array, first: number, passes: number): number | null {
  let sum = 0;
  for (let i = first; i < first + passes; i++) {
    if (2 * i + 1 >= stamps.length) return null;
    const begin = stamps[2 * i] as bigint;
    const end = stamps[2 * i + 1] as bigint;
    if (end <= begin) return null;
    sum += Number(end - begin);
  }
  return sum;
}
