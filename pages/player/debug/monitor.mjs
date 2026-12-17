// Watches playback for stalls and logs the player's state every few seconds. Read only.

import { memoryOf } from "./hooks.mjs";
import { StallDetector } from "./stall-detector.mjs";

const CHECK_MS = 250;
const STATE_MS = 5000;

export class PlaybackMonitor {
  // env: { document, performance, setInterval, requestAnimationFrame }
  constructor(log, env, { detector = new StallDetector() } = {}) {
    this.log = log;
    this.env = env;
    this.detector = detector;
    this.player = null;
    this.viewer = null;
    this.drawn = null;
    this.lastState = null;
    this.timers = [];
    this.running = false;
  }

  start() {
    this.running = true;
    const { env } = this;
    this.timers.push(env.setInterval(() => this.tick(env.performance.now()), CHECK_MS));
    const loop = () => {
      if (!this.running) return;
      this.frame(env.performance.now());
      env.requestAnimationFrame(loop);
    };
    env.requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    for (const timer of this.timers) clearInterval(timer);
  }

  attach({ player = this.player, viewer = this.viewer }) {
    this.player = player;
    this.viewer = viewer;
  }

  // Counts only when the viewer drew since the last animation frame.
  frame(now) {
    const drawn = this.viewer ? this.viewer.framesDrawn : null;
    if (drawn !== null && drawn === this.drawn) return;
    this.drawn = drawn;
    const slow = this.detector.frameDrawn(now);
    if (slow) this.report(slow, now);
  }

  get playing() {
    return !this.env.document.hidden && this.player !== null && !this.player.paused;
  }

  tick(now) {
    if (!this.playing) this.detector.reset(now);
    const stall = this.detector.check(now, this.playing);
    if (stall) this.report(stall, now);
    if (this.lastState === null || now - this.lastState >= STATE_MS) this.state(now);
  }

  report(entry, now) {
    this.log({
      ...entry,
      visible: !this.env.document.hidden,
      player: this.player?.status(now) ?? null,
    });
  }

  state(now) {
    this.lastState = now;
    this.log({
      kind: "state",
      framesDrawn: this.viewer?.framesDrawn ?? null,
      player: this.player?.status(now) ?? null,
      memory: memoryOf(this.env.performance),
    });
  }
}
