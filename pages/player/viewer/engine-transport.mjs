// The playback bar's transport over the running engine, which cannot go back: a forward seek
// runs fast and slows as the frame nears (seekSpeed), a backward one calls onBackward(frame).
// A recorded replay (`ends`) is held paused on its last frame: the engine simulates on past it.

import { track } from "../../usage/track.mjs";

export const SEEK_SPEED = 1000; // asked for while seeking: the engine clamps it to its maximum
const TICK_MS = 16;
// The engine applies a request once per loop pass and plays the frames sent meanwhile. A seek
// never runs at a speed that covers more frames than remain in that measured latency.
export const FIRST_LATENCY_S = 0.25;
const MIN_LATENCY_S = 0.05;
const SPEED_STEPS = [0.5, 2, 8, 32, 128, SEEK_SPEED];

function inFlight(speed, perSecond, latency) {
  return speed * perSecond * latency;
}

// The speed to run at with `remaining` frames to go: the highest step that has
// room for twice its frames in flight. The first lot is played before a
// request for a lower speed is applied, the second before the lower speed
// has played out the frames already sent at the higher one.
export function seekSpeed(remaining, perSecond, latency) {
  const fits = SPEED_STEPS.filter((s) => 2 * inFlight(s, perSecond, latency) <= remaining);
  return fits.length > 0 ? fits[fits.length - 1] : SPEED_STEPS[0];
}

// Whether the engine, asked now to stop, ends on the frame: the slowest speed
// would carry it past the target before the request is applied.
export function atTarget(remaining, perSecond, latency) {
  return remaining <= inFlight(SPEED_STEPS[0], perSecond, latency);
}

// The latency to expect after one measured: it rises at once and falls slowly.
export function nextLatency(latency, measured) {
  return Math.max(MIN_LATENCY_S, measured > latency ? measured : (latency + measured) / 2);
}

export function seekText(seek, frame, speedFactor, perSecond = 30) {
  if (!seek) return "";
  const done = (frame - seek.from) / Math.max(1, seek.target - seek.from);
  const percent = Math.round(Math.min(1, Math.max(0, done)) * 100);
  const total = Math.floor(seek.target / perSecond);
  const time = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  return `simulating to ${time}: ${percent} % (×${speedFactor.toFixed(1)})`;
}

export class EngineTransport {
  // readOnly: a battle watched live, which the engine follows as fast as it can.
  constructor(
    viewer,
    {
      lastFrame,
      onBackward,
      ends = false,
      readOnly = false,
      perSecond = 30,
      now = () => performance.now(),
    },
  ) {
    this.viewer = viewer;
    this.readOnly = readOnly;
    this.lastFrame = lastFrame;
    this.ends = ends;
    this.onBackward = onBackward;
    this.perSecond = perSecond;
    this.now = now;
    this.first = 0;
    this.seeking = null; // {target, from, startedAt, drawnAtStart, restore: {speed, paused}}
    this.seeks = []; // finished seeks, for the checks
    this.asked = null; // {speed, paused, sequence}: the last playback asked for through here
    this.timer = null;
    this.latency = FIRST_LATENCY_S; // seconds from a request to the engine's answer
    this.pending = null; // {sequence, at}: the request whose answer is awaited
    this.published = null; // {frame, at}: the engine's frame as last seen to change
  }

  get last() {
    if (this.ends && this.lastFrame() > 0) return this.lastFrame();
    return Math.max(this.lastFrame(), this.simFrame());
  }

  atEnd() {
    return this.ends && this.lastFrame() > 0 && this.simFrame() >= this.lastFrame();
  }

  // not while a seek runs: it ends there
  holdEnd() {
    if (this.seeking || !this.atEnd() || this.current().paused) return;
    this.setPlayback(this.speed(), true);
  }

  simFrame() {
    return Math.max(0, this.viewer.playback.frame);
  }

  frame() {
    return Math.min(Math.max(0, this.viewer.units.frame), this.last);
  }

  paused() {
    return this.seeking ? this.seeking.restore.paused : this.viewer.playback.paused;
  }

  speed() {
    return this.seeking ? this.seeking.restore.speed : this.viewer.playback.wantedSpeed || 1;
  }

  // While seeking, pausing stops the seek where it is; a speed is kept for afterwards.
  // At a replay's end it stays paused.
  setPlayback(speed, asked) {
    if (this.readOnly) return;
    const paused = asked || this.atEnd();
    if (this.seeking) {
      this.seeking.restore.speed = speed;
      if (paused) this.finish("paused");
      return;
    }
    this.viewer.setPlayback({ speed, paused });
    this.asked = { speed, paused, sequence: this.viewer.playbackWritten };
  }

  // The playback to return to after a seek: the last one asked for through
  // here if nothing was asked for since (the engine may not have applied it
  // yet), else the engine's.
  current() {
    const a = this.asked;
    if (a && a.sequence === this.viewer.playbackWritten)
      return { speed: a.speed, paused: a.paused };
    const { wantedSpeed, paused } = this.viewer.playback;
    return { speed: wantedSpeed || 1, paused };
  }

  // Resolves once the seek is under way (or refused): the bar's seek queue does
  // not wait for the simulation, and the time shown is the engine's own.
  seek(target) {
    if (this.readOnly) return Promise.resolve();
    const at = this.simFrame();
    if (target < at - this.perSecond) this.onBackward(target);
    else if (target > at) this.forward(target, at);
    return Promise.resolve();
  }

  forward(target, at) {
    if (this.seeking) {
      this.seeking.target = target;
      this.seeking.speed = Number.POSITIVE_INFINITY; // a farther target may need a higher speed again
      return;
    }
    this.seeking = {
      target,
      from: at,
      startedAt: this.now(),
      drawnAtStart: this.viewer.framesDrawn,
      restore: this.current(),
    };
    this.published = { frame: at, at: this.now() };
    this.seeking.speed = this.run(this.speedFor(target - at));
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  speedFor(remaining) {
    return seekSpeed(remaining, this.perSecond, this.latency);
  }

  run(speed) {
    this.viewer.setPlayback({ speed, paused: false });
    this.pending = { sequence: this.viewer.playbackWritten, at: this.now() };
    return speed;
  }

  learn(seconds) {
    this.latency = nextLatency(this.latency, seconds);
  }

  measureAnswer() {
    const p = this.pending;
    if (!p || this.viewer.playback.requestSequence < p.sequence) return;
    this.pending = null;
    this.learn((this.now() - p.at) / 1000);
  }

  measureGap() {
    const frame = this.simFrame();
    const last = this.published;
    if (last && frame === last.frame) return;
    this.published = { frame, at: this.now() };
    if (last) this.learn((this.now() - last.at) / 1000);
  }

  tick() {
    const s = this.seeking;
    if (!s) return;
    this.measureAnswer();
    this.measureGap();
    const remaining = s.target - this.simFrame();
    if (atTarget(remaining, this.perSecond, this.latency)) return this.finish("reached");
    const speed = Math.min(s.speed, this.speedFor(remaining)); // never faster again
    if (speed !== s.speed) s.speed = this.run(speed);
  }

  finish(how) {
    const s = this.seeking;
    this.seeking = null;
    this.pending = null;
    this.published = null;
    clearInterval(this.timer);
    this.timer = null;
    this.viewer.setPlayback({
      speed: s.restore.speed,
      paused: how === "paused" || s.restore.paused,
    });
    const seek = {
      how,
      from: s.from,
      target: s.target,
      reachedAt: this.simFrame(),
      shownAt: this.frame(),
      ms: Math.round(this.now() - s.startedAt),
      framesDrawn: this.viewer.framesDrawn - s.drawnAtStart,
    };
    this.seeks.push(seek);
    const seconds = (frame) => Math.round((frame - this.first) / this.perSecond);
    track("seek", { from: seconds(seek.from), to: seconds(seek.target), ms: seek.ms });
  }

  text() {
    return seekText(
      this.seeking,
      this.simFrame(),
      this.viewer.playback.speedFactor,
      this.perSecond,
    );
  }
}
