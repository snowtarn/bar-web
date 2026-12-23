// The Sound events of a read of the event ring (renderer EventCopy) as plays. Only the drawn
// epoch's recent events: a page that fell behind should not play the past all at once.

import { RenderInterface as RI } from "../../../renderer/ts/scene/dist/index.js";

export const EVENT_WORDS = RI.EventRecord.bytes / 4;
export const WORD = {
  frame: RI.EventRecord.frame / 4,
  typeKindSound: RI.EventRecord.type / 4, // type | channel << 8 | sound << 16
  position: RI.EventRecord.position / 4,
  volume: RI.EventRecord.radius / 4,
  unit: RI.EventRecord.unitId / 4,
  teamFlags: RI.EventRecord.team / 4, // team | flags << 8 | duration << 16
  epoch: RI.EventRecord.epoch / 4,
};

export const MAX_AGE_FRAMES = 15; // half a second

const NONE = Object.freeze([]);

// A frame without Sound events makes no garbage.
export function soundEvents(copy, epoch) {
  let plays = NONE;
  for (let i = 0; i < copy.count; i++) {
    const at = i * EVENT_WORDS;
    const packed = copy.words[at + WORD.typeKindSound];
    if ((packed & 0xff) !== RI.EventType.Sound || copy.words[at + WORD.epoch] !== epoch) continue;
    if (plays === NONE) plays = [];
    plays.push(playOf(copy, at, packed));
  }
  return plays;
}

function playOf({ words, floats }, at, packed) {
  const flags = (words[at + WORD.teamFlags] >>> 8) & 0xff;
  return {
    frame: words[at + WORD.frame] | 0,
    sound: packed >>> 16,
    channel: (packed >>> 8) & 0xff,
    volume: floats[at + WORD.volume],
    positioned: (flags & RI.SoundEventFlags.Positioned) !== 0,
    inView: (flags & RI.SoundEventFlags.InView) !== 0,
    position: [
      floats[at + WORD.position],
      floats[at + WORD.position + 1],
      floats[at + WORD.position + 2],
    ],
    unit: words[at + WORD.unit],
  };
}

// The filter's closure lives in recentOf so a frame without plays makes no garbage.
export function freshPlays(plays) {
  return plays.length === 0 ? plays : recentOf(plays);
}

function recentOf(plays) {
  let newest = Number.NEGATIVE_INFINITY;
  for (const p of plays) newest = Math.max(newest, p.frame);
  return plays.filter((p) => p.frame >= newest - MAX_AGE_FRAMES);
}

// The first read of each seek epoch is the state frame: its events are the past, not heard.
export class EpochGate {
  constructor() {
    this.epoch = null;
  }

  accept(epoch) {
    if (epoch === this.epoch) return true;
    this.epoch = epoch;
    return false;
  }
}
