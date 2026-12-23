import assert from "node:assert/strict";
import { test } from "node:test";
import { EventRecord, EventType } from "../../../scene/dist/interface.js";
import { StreamDecoder } from "../decode/decoder.ts";
import { unpackFrame } from "../decode/frame-packet.ts";
import { FIRST, recording } from "../testing/recording.ts";
import { withSoundEvents } from "./sound-track.ts";

function event(type: number, frame = FIRST): Uint32Array {
  const e = new Uint32Array(EventRecord.bytes / 4);
  e[EventRecord.frame / 4] = frame;
  e[EventRecord.type / 4] = type;
  return e;
}
const explosion = event(EventType.Explosion);
const sound = event(EventType.Sound);

test("a frame without Sound events is given back as it is", () => {
  assert.equal(withSoundEvents(explosion, new Uint32Array(0)), explosion);
});

test("Sound events go back after the frame's other events", () => {
  assert.deepEqual(withSoundEvents(explosion, sound), Uint32Array.of(...explosion, ...sound));
});

test("the decoder adds the sounds to its frames only while they are wanted", async () => {
  const decoder = await StreamDecoder.open(
    recording(4, 4, {
      events: (n) => event(EventType.Explosion, n),
      sounds: (n) => event(EventType.Sound, n),
    }),
  );
  const typesNext = async () => {
    const f = await decoder.next();
    const { events } = unpackFrame(f?.packet as ArrayBuffer).frame;
    return [...events.filter((_, i) => i % sound.length === EventRecord.type / 4)];
  };
  assert.deepEqual(await typesNext(), [EventType.Explosion]);
  await decoder.addTrack("sound", FIRST);
  assert.deepEqual(await typesNext(), [EventType.Explosion, EventType.Sound]);
  decoder.removeTrack("sound");
  assert.deepEqual(await typesNext(), [EventType.Explosion]);
});
