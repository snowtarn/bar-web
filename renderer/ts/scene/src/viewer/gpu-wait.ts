// A wait for the GPU, during which the viewer gives it no other frame: a slow one would be given
// one after another and show the first ones late.

export class GpuWait {
  /** Whether it is waited for now. */
  on = false;

  /** Until `idle` settles (it rejects on a lost device), for `limitMs` at the longest. */
  async until(idle: Promise<void>, limitMs: number): Promise<void> {
    this.on = true;
    const limit = new Promise((resolve) => setTimeout(resolve, limitMs));
    await Promise.race([idle, limit]).catch(() => {});
    this.on = false;
  }
}
