// Estimate from progress seen over the last half second of simulation. A sample is valid
// only while the unit keeps its definition and shows a build bar on consecutive draws.
import { grown } from "../frame/growth.ts";
import { FRAMES_PER_SECOND } from "../frame/playback-clock.ts";

const SAMPLE = FRAMES_PER_SECOND / 2;
const STRIDE = 5; // draw, definition, sample frame, progress, seconds

export class BuildTimes {
  private samples = new Float64Array(0);

  reserveIds(slots: number): void {
    this.samples = grown(this.samples, slots, STRIDE);
  }

  restart(): void {
    this.samples.fill(-1);
  }

  seconds(id: number, def: number, draw: number, frame: number, progress: number): number {
    const s = this.samples;
    const at = id * STRIDE;
    const elapsed = frame - (s[at + 2] as number);
    const gain = progress - (s[at + 3] as number);
    const fresh =
      draw === 1 ||
      s[at] !== draw - 1 ||
      s[at + 1] !== def ||
      elapsed < 0 ||
      elapsed > 3 * FRAMES_PER_SECOND ||
      gain < 0;
    s[at] = draw;
    if (fresh || elapsed >= SAMPLE) {
      s[at + 1] = def;
      s[at + 2] = frame;
      s[at + 3] = progress;
      const seconds =
        fresh || gain <= 0 ? 0 : Math.ceil(((1 - progress) * elapsed) / (gain * FRAMES_PER_SECOND));
      s[at + 4] = seconds <= 9999 ? seconds : 0;
    }
    return s[at + 4] as number;
  }
}
