// Plays the Sound events with Web Audio as BAR's engine would: a panner per sound with the
// engine's distance model (attenuation.mjs), the listener at the camera, the voice limiter
// (voices.mjs) and BAR's battle volume by zoom. A sound not decoded yet is skipped and fetched.

import { VOICES_STANDARD } from "../ui/settings.mjs";
import {
  battleZoomScale,
  distanceGain,
  REFERENCE_DISTANCE,
  rolloffOf,
  varied,
} from "./attenuation.mjs";
import { CHANNEL_VOLUMES } from "./sound-settings.mjs";
import { strongest, VoiceLimiter } from "./voices.mjs";

export const NEW_PER_FRAME = 6; // new voices started per drawn frame, the strongest first
export const SILENT_SPEED = 8; // at this speed or faster nothing plays (a fast-forward)
const QUIET = 0.002; // a sound quieter than this at the listener takes no voice
const BATTLE_CHANNEL = 1; // SoundChannel.Battle
const FAR = 1e7; // the panner's maximum distance (the engine has none)

export class SoundEngine {
  constructor({ context, bank, maxVoices = VOICES_STANDARD, random = Math.random }) {
    this.context = context;
    this.bank = bank;
    this.random = random;
    this.limiter = new VoiceLimiter(maxVoices);
    this.items = [];
    this.listener = { position: [0, 0, 0], height: 1, distance: 1 };
    this.muted = false;
    this.master = context.createGain();
    this.effects = context.createGain();
    this.effects.connect(this.master);
    this.channels = new Map(
      Object.keys(CHANNEL_VOLUMES).map((channel) => {
        const gain = context.createGain();
        gain.connect(this.effects);
        return [Number(channel), gain];
      }),
    );
    this.master.connect(context.destination);
    this.stats = {
      events: 0,
      played: 0,
      dropped: 0,
      notLoaded: 0,
      outOfView: 0,
      tooFar: 0,
      reads: 0, // frames read (the page's mount counts them, and the ms spent)
      ms: 0,
    };
  }

  setItems(items) {
    this.items = items;
  }

  // Volumes in 0..1; a channel left out is 1.
  setVolumes({ master, effects, muted, ...channels }) {
    this.master.gain.value = master;
    this.effects.gain.value = effects;
    for (const [channel, name] of Object.entries(CHANNEL_VOLUMES))
      this.channels.get(Number(channel)).gain.value = channels[name] ?? 1;
    this.muted = muted;
    if (muted) for (const v of [...this.limiter.voices]) this.stop(v);
  }

  // Web Audio's listener is written only when the camera moved.
  setListener({ eye, target, distance, height }) {
    if (sameCamera(this.listener, eye, target)) return;
    this.listener = { position: [eye[0], eye[1], eye[2]], target: [...target], height, distance };
    placeListener(this.context.listener, eye, target);
  }

  // inView(position) answers for plays flagged InView.
  play(plays, options) {
    if (plays.length === 0) return; // no garbage for a frame without sound
    const { inView = () => true, speed = 1 } = options ?? {};
    this.stats.events += plays.length;
    this.limiter.expire(this.context.currentTime);
    if (this.muted || speed >= SILENT_SPEED || this.context.state !== "running") return;
    const candidates = [];
    for (const p of plays) {
      const c = this.candidate(p, inView);
      if (c) candidates.push(c);
    }
    const paced = oneUnitInView(candidates);
    for (const c of strongest(paced, NEW_PER_FRAME)) this.start(c);
    this.stats.dropped += candidates.length - Math.min(paced.length, NEW_PER_FRAME);
  }

  candidate(p, inView) {
    const item = this.items[p.sound];
    if (!item?.present) return null;
    if (p.inView && !inView(p.position)) {
      this.stats.outOfView++;
      return null;
    }
    const placed = p.positioned && item.in3d;
    const distance = placed ? distanceBetween(this.listener.position, p.position) : 0;
    if (item.maxDist > 0 && distance > item.maxDist) {
      this.stats.tooFar++;
      return null;
    }
    const rolloff = rolloffOf(item.rolloff, this.listener.height);
    const attenuation = placed ? distanceGain(distance, rolloff) : 1;
    const channel = p.channel === BATTLE_CHANNEL ? battleZoomScale(this.listener.distance) : 1;
    const source = p.volume * item.gain * channel;
    const loudness = Math.min(1, source * attenuation);
    if (loudness < QUIET) return null;
    return {
      p,
      item,
      sound: p.sound,
      priority: item.priority,
      loudness,
      source,
      attenuation,
      rolloff,
      placed,
    };
  }

  start(c) {
    const buffer = this.bank.get(c.item.file);
    if (!buffer) {
      this.stats.notLoaded++;
      return;
    }
    const { play, steal } = this.limiter.admit(c, c.item.maxConcurrent);
    if (!play) {
      this.stats.dropped++;
      return;
    }
    if (steal) this.stop(steal);
    this.limiter.add(this.voice(c, buffer));
    this.stats.played++;
  }

  voice(c, buffer) {
    const ctx = this.context;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.playbackRate.value = varied(c.item.pitch, c.item.pitchMod, this.random);
    const gain = ctx.createGain();
    // OpenAL clamps a source's gain after the distance attenuation: at most 1 here at the start.
    gain.gain.value = Math.min(varied(c.source, c.item.gainMod, this.random), 1 / c.attenuation);
    node.connect(gain);
    const panner = c.placed ? this.panner(c) : null;
    (panner ?? gain).connect(this.channels.get(c.p.channel) ?? this.effects);
    if (panner) gain.connect(panner);
    const voice = {
      sound: c.sound,
      priority: c.priority,
      loudness: c.loudness,
      endsAt: ctx.currentTime + buffer.duration / node.playbackRate.value,
      nodes: [node, gain, panner].filter(Boolean),
    };
    node.onended = () => this.end(voice);
    node.start();
    return voice;
  }

  panner(c) {
    const panner = this.context.createPanner();
    panner.panningModel = "equalpower";
    panner.distanceModel = "inverse";
    panner.refDistance = REFERENCE_DISTANCE;
    panner.rolloffFactor = c.rolloff;
    panner.maxDistance = FAR;
    setPosition(panner, c.p.position);
    return panner;
  }

  stop(voice) {
    try {
      voice.nodes[0].stop();
    } catch {
      // already stopped
    }
    this.end(voice);
  }

  end(voice) {
    this.limiter.remove(voice);
    for (const n of voice.nodes) n.disconnect();
  }
}

// BAR's unit sound effects gadget plays one unit's sounds at a time, a frame apart per kind: of
// the plays flagged InView, only the first unit's.
export function oneUnitInView(candidates) {
  const first = candidates.find((c) => c.p.inView);
  if (!first) return candidates;
  return candidates.filter((c) => !c.p.inView || c.p.unit === first.p.unit);
}

function sameCamera(listener, eye, target) {
  const p = listener.position;
  const t = listener.target;
  return (
    t !== undefined &&
    p[0] === eye[0] &&
    p[1] === eye[1] &&
    p[2] === eye[2] &&
    t[0] === target[0] &&
    t[1] === target[1] &&
    t[2] === target[2]
  );
}

function distanceBetween(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function setPosition(node, [x, y, z]) {
  if (node.positionX) {
    node.positionX.value = x;
    node.positionY.value = y;
    node.positionZ.value = z;
  } else node.setPosition(x, y, z);
}

function placeListener(listener, eye, target) {
  const f = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  const n = Math.hypot(...f) || 1;
  const [fx, fy, fz] = [f[0] / n, f[1] / n, f[2] / n];
  setPosition(listener, eye);
  if (listener.forwardX) {
    listener.forwardX.value = fx;
    listener.forwardY.value = fy;
    listener.forwardZ.value = fz;
    listener.upX.value = 0;
    listener.upY.value = 1;
    listener.upZ.value = 0;
  } else listener.setOrientation(fx, fy, fz, 0, 1, 0);
}
