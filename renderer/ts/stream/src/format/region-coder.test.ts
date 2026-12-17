import assert from "node:assert/strict";
import { test } from "node:test";
import type { RegionWrite } from "./chunk.ts";
import { ColumnSink, ColumnSource, columnNames } from "./chunk-columns.ts";
import { ByteSink } from "./columns.ts";
import { RegionDecoder, RegionEncoder } from "./region-coder.ts";

const NAMES = columnNames({ unit: 8, piece: 4, projectile: 16, event: 12, feature: 8 });

// Builders (region 0): an 8-word header, then 8-word records keyed by the builder's id.
const builders = (...ids: number[]): RegionWrite => ({
  region: 0,
  words: Uint32Array.from([
    1,
    5,
    ids.length,
    64,
    32,
    32,
    0,
    0,
    ...ids.flatMap((id) => [id, 1, 0, 9, 4, 5, 6, 7]),
  ]),
});

function roundTrip(writes: RegionWrite[][]): { decoded: RegionWrite[][]; values: number } {
  const sink = new ColumnSink(NAMES);
  const enc = new RegionEncoder();
  for (const w of writes) enc.encode(w, sink);
  const values = sink.column("region.values").values().length;
  const bytes = new ByteSink();
  sink.encode(bytes);
  const source = new ColumnSource(bytes.bytes(), NAMES);
  const dec = new RegionDecoder();
  return { decoded: writes.map(() => dec.decode(source)), values };
}

test("regions come back exactly, records matched by key when the list shifts", () => {
  const writes = [[builders(10, 11, 12)], [builders(11, 12)], [builders(11, 12, 13)]];
  const { decoded, values } = roundTrip(writes);
  assert.deepEqual(
    decoded.map((f) => f.map((r) => Array.from(r.words))),
    writes.map((f) => f.map((r) => Array.from(r.words))),
  );
  // the first write's 3 records (7 non-zero words each) and the new builder 13's; nothing for 11 and 12 later
  assert.equal(values, 3 * 7 + 7);
});
