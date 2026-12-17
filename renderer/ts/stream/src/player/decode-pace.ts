// The fastest this device's decoder lets a recording play. From the
// decoder's reports (about one a second): frames decoded per second of its
// own work (its waits for the source left out), smoothed; the player plays at
// most a share of that (the worker also packs and posts frames and collects
// garbage), so that a phone that cannot decode in real time plays steadily
// slower ("×0.6: this device cannot decode faster") instead of stuttering.
// Stalls while playing lower the share a little; quiet reports raise it back.

interface DecodeWork {
  framesDecoded: number;
  decodeMs: number;
  waitMs: number;
}

const HEADROOM = 0.85; // of the capacity the player plays at, at most
const MIN_HEADROOM = 0.5;
const STALL_CUT = 0.95; // a stall lowers the headroom by this factor
const RECOVER = 0.01; // a report without a stall gives back this much
const STALL_EVERY_MS = 1000; // stalls closer together than this count once
const MIN_FRAMES = 20; // a report needs this many frames decoded since the last to count
const SMOOTHING = 0.3; // weight of the newest report
const STEP = 0.05; // the limit is a multiple of this (it changes in visible steps)
const NO_LIMIT = Number.POSITIVE_INFINITY;

export class DecodePace {
  /** Frames the decoder makes per second of its work (0: not measured yet). */
  capacity = 0;
  headroom = HEADROOM;
  private last: DecodeWork | null = null;
  private lastStall = Number.NEGATIVE_INFINITY;
  private stalledSinceReport = false;

  /** A report of the decoder's totals so far. */
  report(work: DecodeWork): void {
    const last = this.last;
    if (last && work.framesDecoded < last.framesDecoded) this.last = null; // a new decoder
    if (!last || work.framesDecoded - last.framesDecoded < MIN_FRAMES) {
      this.last ??= { ...work };
      return;
    }
    const frames = work.framesDecoded - last.framesDecoded;
    const ms = work.decodeMs - work.waitMs - (last.decodeMs - last.waitMs);
    this.last = { ...work };
    if (ms > 0) this.addRate((frames / ms) * 1000);
    if (!this.stalledSinceReport) this.headroom = Math.min(HEADROOM, this.headroom + RECOVER);
    this.stalledSinceReport = false;
  }

  /** Playback waited for a frame at `now` (ms). */
  stalled(now: number): void {
    this.stalledSinceReport = true;
    if (now - this.lastStall < STALL_EVERY_MS) return;
    this.lastStall = now;
    this.headroom = Math.max(MIN_HEADROOM, this.headroom * STALL_CUT);
  }

  /** The fastest speed the decoder keeps up with (Infinity until measured). */
  maxSpeed(perSecond: number): number {
    if (this.capacity <= 0) return NO_LIMIT;
    const speed = (this.capacity * this.headroom) / perSecond;
    return Math.max(STEP, Math.floor(speed / STEP) * STEP);
  }

  /** The speed to play at when `wanted` is asked for. */
  speedFor(wanted: number, perSecond: number): number {
    return Math.min(wanted, this.maxSpeed(perSecond));
  }

  private addRate(rate: number): void {
    this.capacity = this.capacity <= 0 ? rate : this.capacity * (1 - SMOOTHING) + rate * SMOOTHING;
  }
}
