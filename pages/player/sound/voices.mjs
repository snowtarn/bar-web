// The voice limiter, as the engine decides (engine AudioChannel::FindSourceAndPlay,
// SoundItem::PlayNow), with loudness breaking ties of priority: BAR gives most sounds priority 0,
// and a near explosion should not lose to a far one. With every voice busy, a new sound takes the
// weakest voice only if it is stronger.

export function stronger(a, b) {
  return b.priority - a.priority || b.loudness - a.loudness;
}

export function strongest(candidates, count) {
  return [...candidates].sort(stronger).slice(0, count);
}

export class VoiceLimiter {
  constructor(maxVoices) {
    this.maxVoices = maxVoices;
    this.voices = []; // {sound, priority, loudness, endsAt, ...}
  }

  // now in seconds.
  expire(now) {
    this.voices = this.voices.filter((v) => v.endsAt > now);
  }

  // steal null: a free voice.
  admit(candidate, maxConcurrent) {
    const same = this.voices.filter((v) => v.sound === candidate.sound).length;
    if (same >= maxConcurrent) return { play: false, steal: null };
    if (this.voices.length < this.maxVoices) return { play: true, steal: null };
    const weakest = this.voices.reduce((w, v) => (stronger(v, w) > 0 ? v : w));
    return stronger(candidate, weakest) < 0
      ? { play: true, steal: weakest }
      : { play: false, steal: null };
  }

  add(voice) {
    this.voices.push(voice);
  }

  remove(voice) {
    this.voices = this.voices.filter((v) => v !== voice);
  }

  get count() {
    return this.voices.length;
  }
}
