// Each player's cursor and pulsing clicks at a time, from the cursor track's parts (track.mjs).
// Pure, and nothing allocated per frame. Moves ease with smoothstep as in BAR
// (gui_ally_cursors.lua), but end at the message's frame, since the whole replay is known.

export const BLEND_FRAMES = 9; // 0.3 s
export const IDLE_FRAMES = 25 * 30;
export const FADE_FRAMES = 5 * 30;
export const PULSE_FRAMES = 24; // a click pulses for 0.8 s of game time
const MAX_PULSES = 64;
export const KEEP_PARTS = 4; // parts held at once, the play head's first

export class CursorFrame {
  constructor(players) {
    this.count = 0;
    this.players = new Int32Array(players);
    this.xs = new Float32Array(players);
    this.zs = new Float32Array(players);
    this.alphas = new Float32Array(players);
    this.pulses = 0;
    this.pulsePlayers = new Int32Array(MAX_PULSES);
    this.pulseKinds = new Uint8Array(MAX_PULSES);
    this.pulseXs = new Float32Array(MAX_PULSES);
    this.pulseZs = new Float32Array(MAX_PULSES);
    this.pulseAges = new Float32Array(MAX_PULSES); // 0 at the click, 1 at its end
  }
}

// The last index i with frames[i] <= t, or -1.
function lastAtOrBefore(frames, t) {
  let lo = 0;
  let hi = frames.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export class CursorTimeline {
  // index: the track's index.json, or the same fields of a track made in the page.
  constructor(index) {
    this.partFrames = index.partFrames;
    this.partCount = index.parts.length;
    this.parts = new Map(); // part number -> decoded part
    this.frame = new CursorFrame(Math.max(1, index.players.length));
  }

  partOf(frame) {
    return Math.min(this.partCount - 1, Math.max(0, Math.floor(frame / this.partFrames)));
  }

  missing(frame) {
    const k = this.partOf(frame);
    return [k, k + 1].filter((p) => p < this.partCount && !this.parts.has(p));
  }

  add(k, part) {
    this.parts.set(k, part);
    this.forgetFar(k);
  }

  forgetFar(k) {
    if (this.parts.size <= KEEP_PARTS) return;
    const far = [...this.parts.keys()].sort((a, b) => Math.abs(b - k) - Math.abs(a - k));
    for (const p of far.slice(0, this.parts.size - KEEP_PARTS)) this.parts.delete(p);
  }

  // t: frames, fractional. shown: Uint8Array by player number, 1 for cursors this view may show.
  at(t, shown) {
    const out = this.frame;
    out.count = 0;
    out.pulses = 0;
    const part = this.parts.get(this.partOf(t));
    if (!part) return out;
    const players = part.players;
    for (let k = 0; k < players.length; k++) {
      const p = players[k];
      if (shown[p.player] !== 1) continue;
      this.placeCursor(p, t, out);
      this.addPulses(p, t, out);
    }
    return out;
  }

  // Written out in one function: numbers passed between functions may be boxed.
  placeCursor(p, t, out) {
    const frames = p.frames;
    const i = lastAtOrBefore(frames, t);
    if (i < 0 || out.count >= out.players.length) return;
    let s = 0;
    if (i + 1 < frames.length) {
      const blend = Math.min(frames[i + 1] - frames[i], BLEND_FRAMES);
      const start = frames[i + 1] - blend;
      if (blend > 0 && t > start) {
        const u = Math.min(1, (t - start) / blend);
        s = u * u * (3 - 2 * u);
      }
    }
    const fadeFrom = IDLE_FRAMES - FADE_FRAMES;
    const age = t - frames[i];
    const alpha = s > 0 || age <= fadeFrom ? 1 : 1 - (age - fadeFrom) / FADE_FRAMES;
    if (alpha <= 0) return;
    const n = out.count++;
    const j = s > 0 ? i + 1 : i;
    out.players[n] = p.player;
    out.xs[n] = p.xs[i] + (p.xs[j] - p.xs[i]) * s;
    out.zs[n] = p.zs[i] + (p.zs[j] - p.zs[i]) * s;
    out.alphas[n] = alpha;
  }

  addPulses(p, t, out) {
    const last = lastAtOrBefore(p.clickFrames, t);
    for (let i = last; i >= 0 && out.pulses < MAX_PULSES; i--) {
      const age = (t - p.clickFrames[i]) / PULSE_FRAMES;
      if (age >= 1) break;
      const n = out.pulses++;
      out.pulsePlayers[n] = p.player;
      out.pulseKinds[n] = p.clickKinds[i];
      out.pulseXs[n] = p.clickXs[i];
      out.pulseZs[n] = p.clickZs[i];
      out.pulseAges[n] = age;
    }
  }
}
