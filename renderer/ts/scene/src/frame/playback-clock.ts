// The renderer's time base, from what the source publishes rather
// than from when frames happen to arrive. The source (the engine side, or the
// recorded-stream player) says with each frame the playback speed, whether it
// is paused, and a seek epoch that changes whenever time does not follow on.
// The time drawn runs at the published speed (not at all while paused) from
// where it is, between the two latest frames read: a new frame moves that
// window on (the time drawn starts at the frame before, or goes on from where
// it waited); the first frame of a new epoch is drawn as it is. Nothing here
// allocates.

/** Simulation frames per second of game time (the engine's GAME_SPEED). */
export const FRAMES_PER_SECOND = 30;
const FRAMES_PER_MS = FRAMES_PER_SECOND / 1000;

/** The playback status's clock fields (PlaybackState has them). */
export interface ClockStatus {
  speedFactor: number;
  paused: boolean;
}

/** The playback status's epoch fields (PlaybackState has them). */
export interface EpochStatus {
  epoch: number;
  epochPublish: number;
}

/**
 * The epoch of the frame that was publish number `published`, given a
 * status read after the frame: the status's epoch from the publish its first
 * frame had on; an older frame is of the epoch before (epochs go up by one,
 * and each begins with a frame).
 */
export function frameEpoch(published: number, status: EpochStatus): number {
  return published >= status.epochPublish ? status.epoch : status.epoch - 1;
}

export class PlaybackClock {
  /** The frame drawn at alpha 0 and the latest frame read (alpha 1). */
  from = -1;
  to = -1;
  private anchorFrame = 0; // the time drawn at anchorNow, before clamping
  private anchorNow = 0;
  private rate = 0; // frames per ms
  private paused = false;
  private speedFactor = 0;

  /** The time drawn at `now` (ms), in simulation frames. */
  at(now: number): number {
    const t = this.anchorFrame + (now - this.anchorNow) * this.rate;
    return Math.min(this.to, Math.max(this.from, t));
  }

  /** How far the time drawn at `now` is from `from` towards `to` (0..1; 1 when they are one frame). */
  alpha(now: number): number {
    const span = this.to - this.from;
    return span > 0 ? (this.at(now) - this.from) / span : 1;
  }

  /**
   * A frame read at `now`: the first of a new epoch (`restart`), drawn as it
   * is, or the next of this one, which the time drawn moves towards. A frame
   * that is not later than the latest one is drawn as it is too.
   */
  frameRead(frame: number, now: number, restart: boolean): void {
    if (restart || frame <= this.to) {
      this.from = frame;
      this.to = frame;
      this.anchor(frame, now);
      return;
    }
    const drawn = this.at(now);
    this.from = this.to;
    this.to = frame;
    this.anchor(Math.max(drawn, this.from), now);
  }

  /** The speed and pause the source published, as of `now`: the time drawn goes on from where it is. */
  setPlayback(status: ClockStatus, now: number): void {
    if (status.paused === this.paused && status.speedFactor === this.speedFactor) return;
    this.anchor(this.at(now), now);
    this.paused = status.paused;
    this.speedFactor = status.speedFactor;
    this.rate = status.paused ? 0 : Math.max(0, status.speedFactor) * FRAMES_PER_MS;
  }

  private anchor(frame: number, now: number): void {
    this.anchorFrame = frame;
    this.anchorNow = now;
  }
}
