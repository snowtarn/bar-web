import assert from "node:assert/strict";
import { test } from "node:test";
import { EventRecord, EventType } from "../../../scene/dist/interface.js";
import { StreamDecoder } from "../decode/decoder.ts";
import { unpackFrame } from "../decode/frame-packet.ts";
import { FIRST, recording } from "../testing/recording.ts";
import {
  encodeSoundChunk,
  type SoundFrame,
  soundChunkReader,
  splitSoundEvents,
  withSoundEvents,
} from "./sound-track.ts";

const W = EventRecord.bytes / 4;
const bits = (x: number) => new Uint32Array(Float32Array.of(x).buffer)[0] as number;
const float = (word: number) => new Float32Array(Uint32Array.of(word).buffer)[0] as number;

// An event record: type, then the fields a Sound event uses.
function event(type: number, o: { frame?: number; sound?: number; x?: number; unit?: number }) {
  const e = new Uint32Array(W);
  e[0] = o.frame ?? FIRST;
  e[1] = type | (1 << 8) | ((o.sound ?? 0) << 16);
  e[2] = bits(o.x ?? 0);
  e[3] = bits(25.5);
  e[4] = bits(-3.25);
  e[8] = bits(5.98);
  e[9] = o.unit ?? 0xffffffff;
  e[10] = 2 | (1 << 8);
  e[11] = 7;
  return e;
}
const sound = (o: { frame?: number; sound?: number; x?: number; unit?: number } = {}) =>
  event(EventType.Sound, o);
const explosion = () => event(EventType.Explosion, {});
const join = (...records: Uint32Array[]) => Uint32Array.from(records.flatMap((r) => [...r]));

// A chunk's frames written and read back.
function roundTrip(frames: SoundFrame[], count: number, quantised = false): SoundFrame[] {
  const reader = soundChunkReader(encodeSoundChunk(FIRST, count, frames, quantised));
  return Array.from({ length: reader.count }, () => {
    const f = reader.next();
    return { frame: f.frame, events: f.events.slice() };
  });
}

test("Sound events are split from the others, each keeping their order", () => {
  const events = join(sound({ sound: 1 }), explosion(), sound({ sound: 2 }));
  const { rest, sounds } = splitSoundEvents(events);
  assert.deepEqual(rest, explosion());
  assert.deepEqual(sounds, join(sound({ sound: 1 }), sound({ sound: 2 })));
});

test("a frame without Sound events is given back as it is", () => {
  const events = explosion();
  assert.equal(splitSoundEvents(events).rest, events);
  assert.equal(withSoundEvents(events, new Uint32Array(0)), events);
});

test("Sound events go back after the frame's other events", () => {
  assert.deepEqual(withSoundEvents(explosion(), sound()), join(explosion(), sound()));
});

test("a lossless sound chunk gives back every Sound event exactly, frame by frame", () => {
  const frames = [
    { frame: FIRST, events: join(sound({ sound: 3, x: 10.3, unit: 4 }), sound({ sound: 9 })) },
    { frame: FIRST + 2, events: sound({ frame: FIRST + 1, sound: 3, x: 11.7, unit: 4 }) },
  ];
  const read = roundTrip(frames, 3);
  assert.deepEqual(
    read.map((f) => f.frame),
    [FIRST, FIRST + 1, FIRST + 2],
  );
  assert.deepEqual(read[0]?.events, frames[0]?.events);
  assert.equal(read[1]?.events.length, 0);
  assert.deepEqual(read[2]?.events, frames[1]?.events);
});

test("a quantised sound chunk keeps positions in whole elmos and everything else exactly", () => {
  const given = sound({ sound: 3, x: 10.3, unit: 4 });
  const [read] = roundTrip([{ frame: FIRST, events: given }], 1, true);
  const got = read?.events as Uint32Array;
  assert.deepEqual([float(got[2] ?? 0), float(got[3] ?? 0), float(got[4] ?? 0)], [10, 26, -3]);
  for (const k of [0, 1, 8, 9, 10, 11]) assert.equal(got[k], given[k], `word ${k}`);
});

test("the decoder adds the sound track's events to its frames only while the track is wanted", async () => {
  const sounds = (n: number) =>
    n === FIRST + 1 ? sound({ frame: n, sound: 5 }) : new Uint32Array(0);
  const decoder = await StreamDecoder.open(recording(4, 4, () => explosion(), sounds));
  const soundsIn = async () => {
    const f = await decoder.next();
    return f ? splitSoundEvents(unpackFrame(f.packet).frame.events).sounds.length / W : -1;
  };
  assert.equal(await soundsIn(), 0);
  await decoder.addTrack("sound", FIRST);
  assert.equal(await soundsIn(), 1);
  decoder.removeTrack("sound");
  assert.equal(await soundsIn(), 0);
});
