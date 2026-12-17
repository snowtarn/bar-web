import assert from "node:assert/strict";
import { test } from "node:test";
import { ColumnSink, ColumnSource } from "./chunk-columns.ts";
import { ByteSink } from "./columns.ts";
import { SeriesReader, SeriesWriter } from "./segment-series.ts";

const NAMES = ["s.entity", "s.comps", "s.comp", "s.frames", "s.a", "s.b"];
const columnOf = (comp: number) => (comp % 2 === 0 ? "s.a" : "s.b");

test("values put frame by frame come back by entity, component and frame", () => {
  const sink = new ColumnSink(NAMES);
  const w = new SeriesWriter("s", columnOf);
  w.put(7, 3, 0, 70);
  w.put(2, 0, 0, 20);
  w.put(7, 3, 2, 72);
  w.put(7, 0, 1, 71);
  w.flush(sink);
  const bytes = new ByteSink();
  sink.encode(bytes);
  const r = new SeriesReader(new ColumnSource(bytes.bytes(), NAMES), "s", columnOf);
  const frame = (t: number) =>
    [2, 7, 9].map((entity) => {
      r.begin(entity, t);
      return [0, 1, 3].map((comp) => r.take(comp, t));
    });
  assert.deepEqual(frame(0), [
    [20, null, null],
    [null, null, 70],
    [null, null, null],
  ]);
  assert.deepEqual(frame(1), [
    [null, null, null],
    [71, null, null],
    [null, null, null],
  ]);
  assert.deepEqual(frame(2)[1], [null, null, 72]);
});

test("begin says whether the entity stored anything in the frame", () => {
  const sink = new ColumnSink(NAMES);
  const w = new SeriesWriter("s", columnOf);
  w.put(7, 3, 0, 70);
  w.put(7, 0, 2, 72);
  w.flush(sink);
  const bytes = new ByteSink();
  sink.encode(bytes);
  const r = new SeriesReader(new ColumnSource(bytes.bytes(), NAMES), "s", columnOf);
  assert.deepEqual(
    [0, 1, 2].map((t) => r.begin(7, t)),
    [true, false, true],
  );
  assert.equal(r.begin(9, 0), false);
});

test("an entity storing twice in a frame is an error", () => {
  const w = new SeriesWriter("s", columnOf);
  w.put(1, 0, 4, 1);
  assert.throws(() => w.put(1, 0, 4, 2), /twice/);
});
