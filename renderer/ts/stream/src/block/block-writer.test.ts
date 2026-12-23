import assert from "node:assert/strict";
import { test } from "node:test";
import { InterfaceReader } from "../../../scene/dist/reader/interface-reader.js";
import { EVENT_RECORD_WORDS, EventType } from "../../../scene/dist/reader/layout.js";
import { EventCopy } from "../../../scene/dist/reader/shot-copies.js";
import type { StreamFrame } from "../format/chunk.ts";
import { FIXTURE, layout } from "../testing/recording.ts";
import { BlockWriter } from "./block-writer.ts";

// A seek's state with `features` feature slots and one explosion of the frames before.
function state(features: number): StreamFrame {
  const events = new Uint32Array(EVENT_RECORD_WORDS);
  events[1] = EventType.Explosion;
  return {
    frame: 100,
    units: new Uint32Array(),
    unitCount: 0,
    pieces: [],
    projectileHeader: [0, 0, 0],
    projectiles: [],
    events,
    featureHeader: null,
    features: Array.from({ length: features }, () => ({ slot: 0, words: new Uint32Array(8) })),
    regions: [],
  };
}

test("after a seek the last frames' events are kept, however many features it announces", () => {
  const writer = new BlockWriter([{ offset: 0, bytes: FIXTURE }], FIXTURE.length);
  writer.publishState(state(layout.eventRecords.capacity));
  const events = new EventCopy(layout.eventRecords.capacity);
  new InterfaceReader(writer.buffer, 0).readEvents(events);
  const type = (i: number) => (events.words[i * EVENT_RECORD_WORDS + 1] as number) & 0xff;
  assert.equal(type(0), EventType.Feature);
  assert.equal(type(events.count - 1), EventType.Explosion);
});
