// Playback as a viewer sees it, sampled on every animation frame: when
// the play head stopped while it should have moved (a stall: playing, not at the
// end, and no new frame for more than STALL_MS), and every SAMPLE_MS what the
// player held ahead. Pure: the page feeds it its clock (measure=playback).

export const STALL_MS = 250;
export const SAMPLE_MS = 250;

export class PlaybackTimeline {
  constructor({ lastFrame, stallMs = STALL_MS, sampleMs = SAMPLE_MS }) {
    this.lastFrame = lastFrame;
    this.stallMs = stallMs;
    this.sampleMs = sampleMs;
    this.stalls = [];
    this.samples = [];
    this.frame = null;
    this.movedAt = null;
    this.open = null; // the stall going on: { start, frame }
    this.lastSample = Number.NEGATIVE_INFINITY;
  }

  // One look at the play head at `now` (ms); `playing`: not paused by the viewer.
  look(now, frame, playing) {
    if (frame !== this.frame || !playing || frame >= this.lastFrame) {
      this.closeStall(now, frame);
      this.frame = frame;
      this.movedAt = now;
      return;
    }
    if (now - this.movedAt > this.stallMs && !this.open) this.open = { start: this.movedAt, frame };
  }

  // A sample of what is held ahead (any fields the page has), at most every sampleMs.
  sample(now, fields) {
    if (now - this.lastSample < this.sampleMs) return;
    this.lastSample = now;
    this.samples.push({ t: Math.round(now), ...fields });
  }

  // Ends the timeline at `now` (a stall still open counts up to now).
  finish(now) {
    this.closeStall(now, this.frame);
    return { stalls: this.stalls, samples: this.samples };
  }

  closeStall(now, frame) {
    if (!this.open) return;
    const { start, frame: at } = this.open;
    this.stalls.push({
      start: Math.round(start),
      end: Math.round(now),
      frame: at,
      resumedAt: frame,
    });
    this.open = null;
  }
}
