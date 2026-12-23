// The playback bar's plain rules: when it shows and hides, where a
// frame is on the line, and seeking while dragging with at most one seek in
// flight. No DOM here (playback-bar.mjs draws it).

import { clock } from "../../ui/clock.mjs";

export const SPEEDS = [0.5, 1, 2, 4, 8, 16];

// The speed a tap on the bar's speed button chooses: the next faster one, and after the
// fastest back to normal speed.
export function nextSpeed(speed, speeds = SPEEDS) {
  return speeds.find((s) => s > speed) ?? 1;
}

// A large screen has the room to keep the bar shown; elsewhere the viewer may choose it.
export const staysShown = (layout, keepBar) => layout === "large" || keepBar;

export const HIDE_MS = 3000; // shown this long after the last touch or mouse movement

// Shows on a poke (a mount, a touch or press, a key, a mouse movement) and hides
// HIDE_MS later, but never while paused, while something holds it (a drag, the
// open gear menu) or when pinned (staysShown).
export class BarVisibility {
  constructor({ hideMs = HIDE_MS, pinned = false } = {}) {
    this.hideMs = hideMs;
    this.pinned = pinned;
    this.lastPoke = Number.NEGATIVE_INFINITY;
    this.holds = new Set();
    this.hiddenByHand = false;
  }

  poke(now) {
    this.lastPoke = now;
    this.hiddenByHand = false;
  }

  hold(reason, on, now) {
    if (on) this.holds.add(reason);
    else if (this.holds.delete(reason)) this.poke(now);
  }

  // A swipe down on the bar: hide now (until the next poke).
  hide() {
    this.hiddenByHand = true;
    this.holds.clear();
  }

  shown(now, { playing }) {
    if (this.pinned) return true;
    if (this.hiddenByHand) return false;
    if (this.holds.size > 0 || !playing) return true;
    return now - this.lastPoke < this.hideMs;
  }
}

// The fraction (0..1) of the line at a frame, and the frame at a fraction.
// What the play button shows: the pause mark while playing, the play mark while paused,
// each a line icon (icons.mjs) as the bar's other buttons are, and what it says.
export function playLook(playing) {
  return playing
    ? { icon: "pause", says: "Pause (space)" }
    : { icon: "play", says: "Play (space)" };
}

export function fractionOf(frame, first, last) {
  if (last <= first) return 0;
  return Math.min(1, Math.max(0, (frame - first) / (last - first)));
}

// The fraction moved to the nearest whole pixel of a line `pixels` wide: the
// line is written again only when its end would move on screen.
export function pixelFraction(fraction, pixels) {
  const steps = Math.max(1, Math.round(pixels));
  return Math.round(Math.min(1, Math.max(0, fraction)) * steps) / steps;
}

export function frameAt(fraction, first, last) {
  const f = Math.min(1, Math.max(0, fraction));
  return Math.round(first + f * (last - first));
}

// The fraction of a line at a horizontal position (pixels), before any clamping.
export function fractionIn(x, left, width) {
  return (x - left) / Math.max(1, width);
}

// What the pointer at `x` over a line {left, width} would seek to: the frame (the
// seek's own mapping), its clock text, and the position clamped to the line,
// measured from the line's left end.
export function scrubAt(x, line, first, last) {
  const frame = frameAt(fractionIn(x, line.left, line.width), first, last);
  const offset = Math.min(line.width, Math.max(0, x - line.left));
  return { frame, text: clock(frame), offset };
}

// Seeks while a finger drags: one seek at a time; while one runs only the
// newest target is kept, and asked for when the running one has finished.
export class SeekQueue {
  constructor(seek) {
    this.seek = seek; // (frame) => Promise
    this.running = null;
    this.next = null;
    this.done = 0;
  }

  request(frame) {
    if (this.running) {
      this.next = frame;
      return;
    }
    this.start(frame);
  }

  start(frame) {
    this.running = Promise.resolve(this.seek(frame))
      .catch(() => {})
      .then(() => {
        this.done++;
        this.running = null;
        const next = this.next;
        this.next = null;
        if (next !== null) this.start(next);
      });
  }

  // Resolves when nothing is running or waiting.
  async idle() {
    while (this.running) await this.running;
  }
}
