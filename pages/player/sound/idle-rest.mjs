// Lets the audio rest while a paused game has nothing to be heard: no sound rings out, no music.
// A sound or music that starts, or the game going on, ends the rest.

const REST_AFTER_MS = 1000; // so that a short pause costs no stop and start

export class IdleRest {
  constructor({ audio, music, paused }) {
    Object.assign(this, { audio, music, paused });
    this.idleMs = 0;
  }

  get idle() {
    return this.paused() && this.audio.engine.limiter.count === 0 && !this.music.playing;
  }

  // Each drawn frame while the audio is there.
  frame(ms) {
    this.idleMs = this.idle ? this.idleMs + ms : 0;
    this.audio.rest(this.idleMs >= REST_AFTER_MS);
  }
}
