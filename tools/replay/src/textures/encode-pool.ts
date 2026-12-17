// Encodes images in several processes (encode-worker.ts), each running the
// pinned encoders on one image at a time: each call is given to the next free
// process. The blocks do not depend on which process made them.
import { type ChildProcess, fork } from "node:child_process";
import { availableParallelism } from "node:os";
import type { ImageJob, ImageResult } from "./encode-job.ts";
import type { Encoders } from "./encoders.ts";

export const DEFAULT_JOBS = availableParallelism();

interface Queued {
  make: () => ImageJob;
  resolve: (result: ImageResult) => void;
  reject: (error: Error) => void;
}

export class EncodePool {
  private readonly idle: ChildProcess[] = [];
  private readonly all: ChildProcess[] = [];
  private readonly queue: Queued[] = [];
  private readonly busy = new Map<ChildProcess, Queued>();

  /** `enc`'s encoders in `processes` processes; each call uses one core (astcenc with one thread). */
  constructor(enc: Encoders, processes = DEFAULT_JOBS) {
    const args = [JSON.stringify({ ...enc, astcThreads: 1 })];
    for (let i = 0; i < Math.max(1, processes); i++) {
      const worker = fork(new URL("./encode-worker.ts", import.meta.url), args, {
        serialization: "advanced",
      });
      worker.on("message", (result: ImageResult) => this.done(worker, result));
      worker.on("exit", (code) =>
        this.failed(worker, new Error(`encoding process exited: ${code}`)),
      );
      this.all.push(worker);
      this.idle.push(worker);
    }
  }

  /**
   * The blocks of the image `make` gives. It is called when a process is free, so that only
   * the images being encoded are held (a strip is a copy of part of its image).
   */
  encode(make: () => ImageJob): Promise<ImageResult> {
    return new Promise((resolve, reject) => {
      this.queue.push({ make, resolve, reject });
      this.next();
    });
  }

  /** Ends the processes (once every call has returned). */
  close(): void {
    for (const worker of this.all) {
      worker.removeAllListeners("exit");
      worker.disconnect();
    }
  }

  private next(): void {
    while (this.idle.length > 0 && this.queue.length > 0) {
      const worker = this.idle.pop() as ChildProcess;
      const queued = this.queue.shift() as Queued;
      this.busy.set(worker, queued);
      worker.send(queued.make());
    }
  }

  private done(worker: ChildProcess, result: ImageResult): void {
    this.busy.get(worker)?.resolve(result);
    this.busy.delete(worker);
    this.idle.push(worker);
    this.next();
  }

  // A process that ended: its call fails, and so does every call still waiting.
  private failed(worker: ChildProcess, error: Error): void {
    this.busy.get(worker)?.reject(error);
    this.busy.delete(worker);
    for (const queued of this.queue.splice(0)) queued.reject(error);
  }
}
