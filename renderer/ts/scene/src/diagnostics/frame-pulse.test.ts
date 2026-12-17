// The pulse makes a dump publish its frame again, as the next frame.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BuilderCopy, FrameCopy, InterfaceReader } from "../reader/interface-reader.ts";
import { FramePulse } from "./frame-pulse.ts";

const FIXTURE = new URL(
  "../../../../../tests/fixtures/render-interface/v13-block.bin",
  import.meta.url,
);

function fixture() {
  const bytes = readFileSync(FIXTURE);
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return { reader: new InterfaceReader(buffer, 0), pulse: new FramePulse(buffer, 0) };
}

test("a pulse publishes the same units as the next frame", () => {
  const { reader, pulse } = fixture();
  const copy = new FrameCopy(reader.capacity);
  reader.readLatest(copy);
  const [frame, units] = [copy.frame, Array.from(copy.words.subarray(0, copy.unitCount * 8))];
  pulse.pulse();
  assert.equal(reader.readLatest(copy), true);
  assert.equal(copy.frame, frame + 1);
  assert.deepEqual(Array.from(copy.words.subarray(0, copy.unitCount * 8)), units);
  pulse.pulse();
  assert.equal(reader.readLatest(copy), true);
  assert.equal(copy.frame, frame + 2);
});

test("a pulse rewrites the piece entries the dump's last frame wrote, and the builder list", () => {
  const { reader, pulse } = fixture();
  const builders = new BuilderCopy(Math.max(1, reader.builderCapacity));
  reader.readBuilders(builders);
  assert.ok(pulse.pieceUnits.length > 0);
  const before = Array.from(pulse.pieceUnits, (id) => reader.pieceSequence(id));
  pulse.pulse();
  const after = Array.from(pulse.pieceUnits, (id) => reader.pieceSequence(id));
  assert.deepEqual(
    after,
    before.map((s) => s + 2),
  );
  assert.equal(reader.readBuilders(builders), true);
});
