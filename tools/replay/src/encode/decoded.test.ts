import assert from "node:assert/strict";
import { test } from "node:test";
import { game, recording7, tank, tree } from "../testing/format7-game.ts";
import { UseCollector } from "./assets.ts";
import { DecodedRecording } from "./decoded.ts";

const FRAMES = 20;
const NAME_BYTES = 320;

// Two tanks drive past a tree that was there from the start; the type's names come later.
const source = () =>
  recording7(
    game(FRAMES, (t) => ({
      units: [tank(2, { x: t }), tank(3, { x: 2 * t })],
      defNames: t === 5 ? [{ def: 12, bytes: new Uint8Array(NAME_BYTES) }] : [],
    })),
    { chunkFrames: 8, trees: [tree(2, 50)] },
  );

test("an encoded recording is read frame by frame, as a raw one is", async () => {
  const recording = new DecodedRecording(source());
  const use = new UseCollector();
  let count = 0;
  for await (const frame of recording.frames()) {
    assert.ok(recording.start, "the start is there with the first frame");
    use.add(frame);
    count++;
  }
  assert.equal(count, FRAMES);
  assert.equal(recording.defNames.length, 1);
  assert.equal(recording.start?.features.size, 1);
});
