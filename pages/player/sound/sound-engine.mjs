// Plays the Sound events with Web Audio as BAR's engine would: a panner per sound with the
// engine's distance model (attenuation.mjs), the listener at the camera, the voice limiter
// (voices.mjs) and BAR's battle volume by zoom and by the fight in view (battle-level.mjs). A sound not decoded yet is skipped and fetched.

import { VOICES_STANDARD } from "../ui/settings.mjs";
import {
  battleZoomScale,
  distanceGain,
  REFERENCE_DISTANCE,
  rolloffOf,
  varied,
} from "./attenuation.mjs";
import { outputLimiter } from "./output-limiter.mjs";
import { CHANNEL_VOLUMES } from "./sound-settings.mjs";
import { strongest, VoiceLimiter } from "./voices.mjs";

export const NEW_PER_FRAME = 6; // new voices started per drawn frame, the strongest first
export const EQUAL_PER_FRAME = 2; // of them, voices of one sound: more at one instant are only louder
export const SILENT_SPEED = 8; // at this speed or faster nothing plays (a fast-forward)
const QUIET = 0.002; // a sound quieter than this at the listener takes no voice
const BATTLE_CHANNEL = 1; // SoundChannel.Battle
const CUT_FADE = 0.004; // seconds: a voice cut off falls by 1/e in this, as a hard stop clicks
const CUT_SECONDS = 0.025; // and stops, inaudible, after this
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
    this.fight = context.createGain();
    this.fight.connect(this.effects);
    this.battleZoom = context.createGain(); // BAR's volume of the battle channel by zoom
    this.battleZoom.gain.value = battleZoomScale(this.listener.distance);
    this.battleZoom.connect(this.fight);
    this.channels = new Map(
      Object.keys(CHANNEL_VOLUMES).map((channel) => {
        const gain = context.createGain();
        gain.connect(Number(channel) === BATTLE_CHANNEL ? this.battleZoom : this.effects);
        return [Number(channel), gain];
      }),
    );
    this.output = outputLimiter(context); // the music's too
    this.master.connect(this.output);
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
    if (muted) this.stopAll();
  }

  // Web Audio's listener is written only when the camera moved. Zooming changes the sounds already
  // playing too, as in the engine: their rolloff by the camera's height, BAR's battle volume.
  setListener({ eye, target, distance, height }) {
    if (sameCamera(this.listener, eye, target)) return;
    this.listener = { position: [eye[0], eye[1], eye[2]], target: [...target], height, distance };
    placeListener(this.context.listener, eye, target);
    this.battleZoom.gain.value = battleZoomScale(distance);
    for (const { panner, itemRolloff } of this.limiter.voices)
      if (panner) panner.rolloffFactor = rolloffOf(itemRolloff, height);
  }

  // 0..1, of the battle channel. Sounds do not lose their voices by it: it turns all down alike.
  setBattleLevel(level) {
    this.fight.gain.value = level;
  }

  // inView(play) answers for plays flagged InView.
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
    this.stats.dropped += candidates.length - this.startStrongest(paced);
  }

  // The number started or still to be loaded. A sound that may not play leaves its place to the next.
  startStrongest(candidates) {
    const equal = new Map(); // sound -> voices started, or EQUAL_PER_FRAME
    let started = 0;
    for (const c of strongest(candidates)) {
      if (started === NEW_PER_FRAME) break;
      const same = equal.get(c.sound) ?? 0;
      if (same === EQUAL_PER_FRAME) continue;
      const plays = this.start(c);
      equal.set(c.sound, plays ? same + 1 : EQUAL_PER_FRAME); // refused: so are its weaker equals
      if (plays) started++;
    }
    return started;
  }

  candidate(p, inView) {
    const item = this.items[p.sound];
    if (!item?.present) return null;
    if (p.inView && !inView(p)) {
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
    const zoom = p.channel === BATTLE_CHANNEL ? battleZoomScale(this.listener.distance) : 1;
    const source = p.volume * item.gain;
    const loudness = Math.min(1, source * attenuation) * zoom;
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

  // False if no voice may play it.
  start(c) {
    const buffer = this.bank.get(c.item.file);
    if (!buffer) {
      this.stats.notLoaded++;
      return true;
    }
    const { play, steal } = this.limiter.admit(c, c.item.maxConcurrent);
    if (!play) return false;
    if (steal) this.stop(steal);
    this.limiter.add(this.voice(c, buffer));
    this.stats.played++;
    return true;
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
      panner,
      itemRolloff: c.item.rolloff,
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

  // Its place is free at once; its nodes go when it ends.
  stop(voice) {
    const [source, gain] = voice.nodes;
    const now = this.context.currentTime;
    gain.gain.setTargetAtTime(0, now, CUT_FADE);
    source.stop(now + CUT_SECONDS);
    this.limiter.remove(voice);
  }

  stopAll() {
    for (const voice of this.limiter.voices) this.stop(voice);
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
