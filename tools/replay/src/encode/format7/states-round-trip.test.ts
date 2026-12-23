// Stunned and cloaked units, explosions all players see and the wind, written as a recording and read
// back by the player's decoder, played and after a seek.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EventRecord,
  EventType,
  ExplosionEventFlags,
  Flags,
  Header,
  TeamStateHeader,
  TeamStateRecord,
  UnitRecord,
} from "../../../../../renderer/ts/scene/dist/interface.js";
import { REGION_FIELDS } from "../../../../../renderer/ts/stream/src/block/block-layout.ts";
import { StreamDecoder } from "../../../../../renderer/ts/stream/src/decode/decoder.ts";
import { unpackFrame } from "../../../../../renderer/ts/stream/src/decode/frame-packet.ts";
import type { MemorySource } from "../../../../../renderer/ts/stream/src/fetch/source.ts";
import type { StreamFrame } from "../../../../../renderer/ts/stream/src/format/frame.ts";
import { FIRST, game, record, recording7, tank } from "../../testing/format7-game.ts";

const TEAM_STATES = REGION_FIELDS.indexOf(Header.teamStatesOffset);
const { Stunned, Cloaked } = Flags;
const FRAMES = 24;
const CUT = { chunkFrames: 5, worldChunks: 2 };

const open = async (source: MemorySource) => {
  const decoder = await StreamDecoder.open(source);
  decoder.opened();
  return decoder;
};

/** What `of` says of each frame, played from the start. */
async function played<T>(source: MemorySource, of: (f: StreamFrame) => T): Promise<T[]> {
  const decoder = await open(source);
  const out: T[] = [];
  for (let f = await decoder.next(); f; f = await decoder.next())
    out.push(of(unpackFrame(f.packet).frame));
  return out;
}

/** What `of` says of each frame after a seek to it. */
async function sought<T>(source: MemorySource, of: (f: StreamFrame) => T): Promise<T[]> {
  const out: T[] = [];
  for (let t = 0; t < FRAMES; t++) {
    const { packet } = await (await open(source)).seek(FIRST + t);
    out.push(of(unpackFrame(packet).frame));
  }
  return out;
}

const columnsOf = async (source: MemorySource) =>
  ((await source.manifest()) as unknown as { columns: { name: string }[] }).columns.map(
    (c) => c.name,
  );

const unitFlags = (f: StreamFrame) =>
  (f.units[UnitRecord.flags >> 2] as number) >>> ((UnitRecord.flags % 4) * 8);

/** Stunned over the seam of two chunks, and cloaked for a while in it. */
const flagsAt = (t: number) => (t >= 3 && t < 12 ? Stunned : 0) | (t >= 8 && t < 17 ? Cloaked : 0);
const stunnedGame = game(FRAMES, (t) => ({ units: [tank(3, { x: t, flags: flagsAt(t) })] }));

test("units are stunned and cloaked in the very frames they were", async () => {
  const source = recording7(stunnedGame, CUT);
  const wanted = Array.from({ length: FRAMES }, (_, t) => flagsAt(t));
  assert.deepEqual(await played(source, unitFlags), wanted);
  assert.deepEqual(await sought(source, unitFlags), wanted);
});

const explosion = (frame: number, flags: number) =>
  record(EventRecord.bytes, {
    [EventRecord.frame]: frame,
    [EventRecord.type]: EventType.Explosion,
    [EventRecord.flags & ~3]: flags << ((EventRecord.flags % 4) * 8),
  });

test("an explosion all players see is one after a seek too", async () => {
  const frames = game(FRAMES, (t) => ({
    events:
      t === 6 ? [explosion(FIRST + t, 0), explosion(FIRST + t, ExplosionEventFlags.SeenByAll)] : [],
  }));
  const flags = (f: StreamFrame) => {
    const bytes = new Uint8Array(f.events.slice().buffer);
    return Array.from(
      { length: bytes.length / EventRecord.bytes },
      (_, i) => bytes[i * EventRecord.bytes + EventRecord.flags],
    );
  };
  const source = recording7(frames, CUT);
  assert.deepEqual((await played(source, flags))[6], [0, ExplosionEventFlags.SeenByAll]);
  assert.deepEqual((await sought(source, flags))[20], [0, ExplosionEventFlags.SeenByAll]);
});

/** The teams' resources with the wind along x. */
const teamsInWind = (x: number) => {
  const words = new Uint32Array((TeamStateHeader.bytes + TeamStateRecord.bytes) / 4);
  new Float32Array(words.buffer)[TeamStateHeader.wind / 4] = x;
  return { region: TEAM_STATES, words };
};
const windyGame = game(FRAMES, (t) => ({ regions: [teamsInWind(5 + t / 4)] }));

/** The wind along x that holds in each frame. */
function windsOf(frames: StreamFrame[]): number[] {
  let wind = Number.NaN;
  return frames.map((f) => {
    const region = f.regions.find((r) => r.region === TEAM_STATES);
    if (region) wind = new Float32Array(region.words.buffer, region.words.byteOffset)[5] as number;
    return wind;
  });
}

const itself = (f: StreamFrame) => structuredClone(f);

test("the wind is never far off, and changes in few frames", async () => {
  const source = recording7(windyGame, { ...CUT, windKnown: true });
  const winds = windsOf(await played(source, itself));
  winds.forEach((x, t) => {
    assert.ok(Math.abs(x - (5 + t / 4)) <= 1.07, `frame ${t}: ${x}`);
  });
  assert.ok(new Set(winds).size <= 6);
  const afterSeeks = (await sought(source, itself)).flatMap((f) => windsOf([f]));
  assert.deepEqual(afterSeeks, winds);
});

test("a recording says nothing of what never was, or was not recorded", async () => {
  const calm = game(FRAMES, () => ({ units: [tank(3, { x: 1 })], regions: [teamsInWind(5)] }));
  const columns = await columnsOf(recording7(calm, CUT));
  assert.deepEqual(
    columns.filter((name) => /stunned|cloaked|seenByAll|wind/.test(name)),
    [],
  );
});
