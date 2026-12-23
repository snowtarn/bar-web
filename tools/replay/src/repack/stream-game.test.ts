import assert from "node:assert/strict";
import { test } from "node:test";
import type { GameFrame } from "../encode/replay.ts";
import { smallStream } from "../testing/small-stream.ts";
import { streamGame } from "./stream-game.ts";

const FIRST = 100;

async function framesOf(frames: AsyncIterable<GameFrame>): Promise<GameFrame[]> {
  return Array.fromAsync(frames);
}

const placeOf = (f: GameFrame) => new Float32Array(f.units.buffer)[2];

test("every frame is given, and keeps its values when the next ones are read", async () => {
  const frames = await framesOf((await streamGame(await smallStream())).frames);
  assert.deepEqual(
    frames.map((f) => f.frame),
    Array.from({ length: 12 }, (_, t) => FIRST + t),
  );
  assert.deepEqual(
    frames.map(placeOf),
    Array.from({ length: 12 }, (_, t) => t + 1),
  );
});

test("the frames have the sides' views, the units' details and the types' names", async () => {
  const frames = await framesOf((await streamGame(await smallStream())).frames);
  assert.deepEqual(frames[2]?.view.teams[0]?.flags, Uint32Array.of(3, 1));
  assert.deepEqual(
    frames.map((f) => f.details.units.length),
    [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0],
  );
  assert.deepEqual(
    frames.flatMap((f) => f.defNames.map((n) => [f.frame, n.def])),
    [[FIRST, 12]],
  );
});

test("the map's height files stay as they are, and the wind stays unknown", async () => {
  const source = await smallStream();
  const { start } = await streamGame(source);
  assert.deepEqual(await start.writeHeights("", ""), (await source.manifest()).heights);
  assert.equal(start.windKnown, false);
});

test("a recording that lacks something is refused", async () => {
  const refused = async (changed: Parameters<typeof smallStream>[0], why: RegExp) =>
    assert.rejects(streamGame(await smallStream(changed)), why);
  await refused({ formatVersion: 5 }, /format 5/);
  await refused({ tier: "thin" }, /tier thin/);
  await refused({ tracks: ["view", "sound"] }, /without its details/);
  await refused({ heights: undefined }, /without height files/);
});
