// Where the time of reading a new simulation frame goes, phase by phase, summed
// over the frames read (performance.now() between phases; nothing allocated).

export const READ_PHASES = [
  "copy", // the frame slot's records
  "mirror", // the units' places
  "poses", // their pieces
  "shots", // projectiles and events, uploaded
  "features",
  "builders",
  "asks", // models and icons of new definitions
] as const;

export type ReadPhase = (typeof READ_PHASES)[number];

export interface ReadSummary {
  frames: number;
  msPerFrame: Record<ReadPhase, number>;
  uploadBytesPerFrame: number; // piece transforms uploaded to the GPU, per frame read
  uploadCallsPerFrame: number; // in how many writes
}

export class ReadProfile {
  frames = 0;
  uploadBytes = 0;
  uploadCalls = 0;
  private readonly ms = new Float64Array(READ_PHASES.length);
  private last = 0;
  private phase = 0;

  /** A frame starts being read (before its copy). */
  begin(): void {
    this.frames++;
    this.phase = 0;
    this.last = performance.now();
  }

  /** The current phase ended. */
  mark(): void {
    const now = performance.now();
    this.ms[this.phase] = (this.ms[this.phase] as number) + now - this.last;
    this.last = now;
    this.phase = Math.min(this.phase + 1, READ_PHASES.length - 1);
  }

  reset(): void {
    this.frames = 0;
    this.uploadBytes = 0;
    this.uploadCalls = 0;
    this.ms.fill(0);
  }

  summary(): ReadSummary {
    const n = Math.max(1, this.frames);
    const round = (x: number) => Math.round((x / n) * 1000) / 1000;
    const msPerFrame = Object.fromEntries(
      READ_PHASES.map((name, i) => [name, round(this.ms[i] as number)]),
    ) as Record<ReadPhase, number>;
    return {
      frames: this.frames,
      msPerFrame,
      uploadBytesPerFrame: Math.round(this.uploadBytes / n),
      uploadCallsPerFrame: Math.round((this.uploadCalls / n) * 10) / 10,
    };
  }
}
