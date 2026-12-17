import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EventRecord,
  EventType,
  SoundItemRecord,
  TableHeader,
} from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { HeaderField } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import { countSounds, soundFiles } from "./sound-use.ts";

// Event records (in words) of the given types, each naming `sound` in its weapon field.
function events(...list: [type: number, sound: number][]): Uint32Array {
  const words = new Uint32Array((list.length * EventRecord.bytes) / 4);
  list.forEach(([type, sound], i) => {
    words[(i * EventRecord.bytes + EventRecord.type) / 4] = type | (sound << 16);
  });
  return words;
}

// A block of only a header and a sound item table naming these files (ids 1, 2, ...).
function blockWithSounds(files: string[]): Uint8Array {
  const table = 256;
  const records = table + TableHeader.bytes;
  const block = new Uint8Array(records + (files.length + 1) * SoundItemRecord.bytes);
  const view = new DataView(block.buffer);
  view.setUint32(HeaderField.soundItemsOffset, table, true);
  view.setUint32(table + TableHeader.count, files.length + 1, true);
  view.setUint32(table + TableHeader.recordBytes, SoundItemRecord.bytes, true);
  view.setUint32(table + TableHeader.recordsOffset, TableHeader.bytes, true);
  files.forEach((file, i) => {
    const at = records + (i + 1) * SoundItemRecord.bytes + SoundItemRecord.file;
    block.set(new TextEncoder().encode(file), at);
  });
  return block;
}

test("only Sound events count, by their sound; sound 0 is none", () => {
  const plays = new Map<number, number>();
  countSounds(events([EventType.Sound, 2], [EventType.Explosion, 2], [EventType.Sound, 0]), plays);
  countSounds(events([EventType.Sound, 2], [EventType.Sound, 1]), plays);
  assert.deepEqual(
    [...plays],
    [
      [2, 2],
      [1, 1],
    ],
  );
});

test("the files of the sounds played, most played first", () => {
  const block = blockWithSounds(["sounds/a.wav", "sounds/b.wav", "sounds/c.wav"]);
  const plays = new Map([
    [1, 1],
    [2, 5],
    [9, 3], // not in the table
  ]);
  assert.deepEqual(soundFiles(block, plays), [
    { file: "sounds/b.wav", plays: 5 },
    { file: "sounds/a.wav", plays: 1 },
  ]);
});
