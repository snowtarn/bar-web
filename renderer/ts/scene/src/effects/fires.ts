// The fires drawn: burning trees (tree-fires.ts), fresh wrecks (wreck-fires.ts)
// and what flying pieces trail (debris-trails.ts). Their particles are laid as the time drawn passes each
// frame, like the smoke trails. After a restart the last frames are laid
// again, so a fire is there at once, as old as it is.

import { FireParticles, type FireSource, LONGEST_LIFE } from "./fire-particles.ts";

export class Fires {
  /** Updates that wrote particles (a backend uploads when this changes). */
  reads = 0;
  /** Smoke is drawn and no flame left out (off: thinned). */
  full = true;

  private readonly particles = new FireParticles();
  private readonly sources: readonly FireSource[];
  private last = Number.NEGATIVE_INFINITY; // the frame laid last

  constructor(sources: readonly FireSource[]) {
    this.sources = sources;
  }

  /** The particles, FIRE_FLOATS each. */
  get data(): Float32Array<ArrayBuffer> {
    return this.particles.data;
  }

  /** Where the latest update wrote: runCount runs of (first particle, length). */
  get runs(): Int32Array {
    return this.particles.runs;
  }

  get runCount(): number {
    return this.particles.runCount;
  }

  /** The particles to draw, from the first: none once the last has gone. */
  get drawn(): number {
    return this.particles.drawnAt(this.last);
  }

  /** Time did not follow on: the particles go; the next update lays the last frames again. */
  restart(): void {
    this.last = Number.NEGATIVE_INFINITY;
    this.particles.clear();
  }

  /** Lays the particles up to simulation time `time`. */
  update(time: number): void {
    if (!Number.isFinite(time)) return;
    const target = Math.floor(time);
    const first = Math.max(this.last + 1, target - LONGEST_LIFE);
    if (first > target) return;
    this.particles.mark();
    for (let f = first; f <= target; f++) this.lay(f);
    this.last = target;
    if (this.particles.findRuns()) this.reads++;
  }

  private lay(f: number): void {
    this.particles.beginFrame();
    for (const source of this.sources) source.want(f, this.particles);
    this.particles.shareOut(this.full);
    for (const source of this.sources) source.lay(f, this.particles);
  }
}
