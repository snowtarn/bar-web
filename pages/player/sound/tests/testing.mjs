// Test helpers for the sound modules: event copies, sound items and a stand-in
// for an AudioContext that records what was made and started.
import { RenderInterface as RI } from "../../../../renderer/ts/scene/dist/index.js";

const EVENT_WORDS = RI.EventRecord.bytes / 4;

// An EventCopy-like {words, floats, count} of events {type, channel, sound, frame,
// epoch, position, volume, flags}.
export function eventCopy(events) {
  const words = new Uint32Array(events.length * EVENT_WORDS);
  const floats = new Float32Array(words.buffer);
  events.forEach((e, i) => {
    const at = i * EVENT_WORDS;
    const w = (field) => at + RI.EventRecord[field] / 4;
    words[w("frame")] = e.frame ?? 0;
    words[w("type")] =
      (e.type ?? RI.EventType.Sound) | ((e.channel ?? 1) << 8) | ((e.sound ?? 1) << 16);
    floats.set(e.position ?? [0, 0, 0], w("position"));
    floats[w("radius")] = e.volume ?? 1;
    words[w("unitId")] = e.unit ?? RI.NO_UNIT;
    words[w("team")] = 0xff | ((e.flags ?? RI.SoundEventFlags.Positioned) << 8);
    words[w("epoch")] = e.epoch ?? 1;
  });
  return { words, floats, count: events.length };
}

// A sound item as the reader gives it (sound-records.ts).
export function item(values = {}) {
  return {
    present: true,
    in3d: true,
    gain: 1,
    gainMod: 0,
    pitch: 1,
    pitchMod: 0,
    rolloff: 1,
    maxDist: 0,
    priority: 0,
    maxConcurrent: 16,
    name: "boom",
    file: "sounds/boom.wav",
    ...values,
  };
}

// A play as sound-events.mjs gives it.
export function play(values = {}) {
  return {
    frame: 10,
    sound: 1,
    channel: 1,
    volume: 1,
    positioned: true,
    inView: false,
    position: [0, 0, 0],
    unit: 0,
    ...values,
  };
}

const param = (value = 0) => ({
  value,
  setTargetAtTime(target) {
    this.value = target;
  },
});
const node = (extra = {}) => ({ connect() {}, disconnect() {}, ...extra });

// An AudioContext stand-in: `started` lists the buffer sources started; it
// starts in `state` and resume() and suspend() change it.
export function fakeContext(state = "running") {
  const ctx = {
    state,
    resume: async () => {
      ctx.state = "running";
    },
    suspend: async () => {
      ctx.state = "suspended";
    },
    close: async () => {
      ctx.state = "closed";
    },
    decodeAudioData: async () => buffer(1),
    currentTime: 0,
    destination: node(),
    started: [],
    panners: [],
    listener: {
      positionX: param(),
      positionY: param(),
      positionZ: param(),
      forwardX: param(),
      forwardY: param(),
      forwardZ: param(),
      upX: param(),
      upY: param(),
      upZ: param(),
    },
    gains: [],
    createGain() {
      const gain = node({ gain: param(1) });
      ctx.gains.push(gain);
      return gain;
    },
    createDynamicsCompressor: () =>
      node({
        threshold: param(),
        knee: param(),
        ratio: param(),
        attack: param(),
        release: param(),
      }),
    createPanner() {
      const p = node({ positionX: param(), positionY: param(), positionZ: param() });
      ctx.panners.push(p);
      return p;
    },
    createBufferSource() {
      const source = node({
        playbackRate: param(1),
        start() {
          ctx.started.push(source);
        },
        stop(at = 0) {
          source.stopped = true;
          source.stoppedAt = at;
        },
      });
      return source;
    },
  };
  return ctx;
}

// A decoded sound of `seconds`.
export function buffer(seconds = 1) {
  return { duration: seconds, length: seconds * 44100, numberOfChannels: 1 };
}
