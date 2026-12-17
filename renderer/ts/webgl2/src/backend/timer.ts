// The GPU's time of each frame drawn (webgpu's backend/timer.ts's counterpart), from
// EXT_disjoint_timer_query_webgl2 where the browser offers it: a
// TIME_ELAPSED query around each frame's draws, read once the measurement
// ends. Results are only available between tasks, so reading waits a task at
// a time (nextTask); a disjoint operation (the GPU's clock changed meanwhile)
// voids the whole measurement.

const NS_PER_MS = 1e6;

/** The extension's names (WebGL's typings do not have them). */
interface TimerQueryExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/** Resolves in the next task (a message to oneself: not clamped like setTimeout). */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/** Waits a task at a time until `done()` is true or `limit` ms passed; returns `done()`. */
export async function poll(done: () => boolean, limit = 5000): Promise<boolean> {
  const started = performance.now();
  while (!done()) {
    if (performance.now() - started > limit) return false;
    await nextTask();
  }
  return true;
}

export class GlTimer {
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: TimerQueryExt;
  private readonly queries: WebGLQuery[] = [];
  private readonly capacity: number;
  private open = false;

  private constructor(gl: WebGL2RenderingContext, ext: TimerQueryExt, frames: number) {
    this.gl = gl;
    this.ext = ext;
    this.capacity = Math.max(1, frames);
    gl.getParameter(ext.GPU_DISJOINT_EXT); // clears the flag: only what follows counts
  }

  /** A timer for `frames` frames if the context has the extension, else null. */
  static create(gl: WebGL2RenderingContext, frames: number): GlTimer | null {
    const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as TimerQueryExt | null;
    return ext ? new GlTimer(gl, ext, frames) : null;
  }

  /** Starts timing a frame's draws (unless the timer is full). */
  begin(): void {
    if (this.queries.length >= this.capacity) return;
    const query = this.gl.createQuery();
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    this.queries.push(query);
    this.open = true;
  }

  /** Ends the frame begun. */
  end(): void {
    if (!this.open) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.open = false;
  }

  /** Each timed frame's GPU time in ms (in order); empty if a disjoint operation voided them. */
  async read(): Promise<Float64Array> {
    const { gl } = this;
    const last = this.queries.at(-1);
    if (last) await poll(() => gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE) === true);
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT) === true;
    const out: number[] = [];
    for (const query of this.queries) {
      const ready = gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) === true;
      if (ready && !disjoint)
        out.push((gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / NS_PER_MS);
      gl.deleteQuery(query);
    }
    return Float64Array.from(out);
  }
}
