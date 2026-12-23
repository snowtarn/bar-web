// The page's AudioContext, sound bank and sound engine, made only when the sound first starts
// in a gesture. Until then, and while muted or held back by the browser, no audio work at all.

import { NATIVE_RATE, VOICES_STANDARD } from "../ui/settings.mjs";
import { DEFAULT_BUDGET_BYTES, PHONE_BUDGET_BYTES, SoundBank } from "./sound-bank.mjs";
import { SoundEngine } from "./sound-engine.mjs";

function copyOf(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

// At BAR's sounds' own rate decoding needs no resampling: the device's 48 kHz costs about
// 5 ms/s more on a Mac in a busy stretch and 8 % more decoded memory.
function newContext(sampleRate) {
  try {
    return new AudioContext({ latencyHint: "interactive", sampleRate });
  } catch {
    return new AudioContext({ latencyHint: "interactive" }); // a browser without that rate
  }
}

export class PageAudio {
  constructor(options) {
    this.options = options;
    this.context = null;
    this.bank = null;
    this.engine = null;
    this.muted = false;
    this.resting = false; // suspended while there is nothing to hear
    this.onStateChange = () => {};
  }

  // At rest too: what starts to play is heard, as the rest then ends.
  get audible() {
    return (this.state === "running" || this.resting) && !this.muted;
  }

  get state() {
    return this.context?.state ?? "none";
  }

  // What everything heard connects to; there while the context is.
  get output() {
    return this.engine?.output ?? null;
  }

  // Call it in a gesture.
  start(volumes) {
    if (!this.context) this.make(volumes);
    this.resting = false;
    if (this.context.state !== "running") return this.context.resume();
    return Promise.resolve();
  }

  // Suspends the context, or lets it run again.
  rest(on) {
    if (on === this.resting || !this.audible) return;
    this.resting = on;
    const done = on ? this.context.suspend() : this.context.resume();
    done.catch(() => {}); // closed meanwhile
  }

  // Muting suspends the context (no audio work on a phone while muted).
  setVolumes(volumes) {
    this.muted = volumes.muted;
    if (this.muted) this.resting = false;
    this.engine?.setVolumes(volumes);
    if (volumes.muted && this.context?.state === "running") return this.context.suspend();
    return Promise.resolve();
  }

  voices() {
    return this.options.voices?.() ?? VOICES_STANDARD;
  }

  syncVoices() {
    const limiter = this.engine?.limiter;
    if (!limiter || limiter.maxVoices === this.voices()) return;
    limiter.maxVoices = this.voices();
    this.options.onVoices?.(limiter.maxVoices);
  }

  // For a new sample rate: decoded sounds are for the old rate, so they go with the old context.
  // Call it in a gesture.
  restart(volumes) {
    const old = this.context;
    if (!old) return Promise.resolve();
    old.onstatechange = null;
    this.resting = false;
    this.context = this.engine = this.bank = null;
    const closing = old.close();
    return this.muted ? closing : Promise.all([closing, this.start(volumes)]);
  }

  make(volumes) {
    const o = this.options;
    const context = (o.makeContext ?? newContext)(o.sampleRate?.() ?? NATIVE_RATE);
    this.bank = new SoundBank({
      read: o.read,
      decode: (bytes) => context.decodeAudioData(copyOf(bytes)),
      ready: o.streamReady ?? (() => true),
      budgetBytes: o.phone ? PHONE_BUDGET_BYTES : DEFAULT_BUDGET_BYTES,
    });
    this.engine = new SoundEngine({
      context,
      bank: this.bank,
      maxVoices: this.voices(),
    });
    o.onVoices?.(this.voices());
    this.engine.setVolumes(volumes);
    for (const file of o.preload ?? []) this.bank.request(file);
    context.onstatechange = () => this.onStateChange();
    this.context = context;
  }
}
