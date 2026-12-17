import assert from "node:assert/strict";
import { test } from "node:test";
import { UseCollector } from "./assets.ts";
import type { Recording } from "./recording.ts";
import type { Frame } from "./replay.ts";

const LIVE = 1 << 24;
const RECORD_BYTES = 256;

// A definition table (16-byte header, then records) whose record `id` names `model`.
function definitions(models: string[]): Uint8Array {
  const out = new Uint8Array(16 + models.length * RECORD_BYTES);
  new Uint32Array(out.buffer, 0, 4).set([1, models.length, RECORD_BYTES, 16]);
  for (const [id, model] of models.entries())
    out.set(new TextEncoder().encode(model), 16 + id * RECORD_BYTES + 64);
  return out;
}

// A frame with units of the given definitions (8-word records) and feature slot writes.
function frame(unitDefs: number[], featureWords: number[]): Frame {
  const units = new Uint32Array(unitDefs.length * 8);
  for (const [r, def] of unitDefs.entries()) units[r * 8 + 1] = def;
  const features = featureWords.map((w, slot) => ({ slot, words: Uint32Array.of(0, 0, w) }));
  return { unitCount: unitDefs.length, units, features, events: new Uint32Array(0) } as Frame;
}

// A recording read to its end, with unit and feature definition tables.
function recording(units: string[], features: string[]): Recording {
  const tables = [definitions(units), new Uint8Array(0), new Uint8Array(0), definitions(features)];
  const replay = { tableBytes: (t: number) => tables[t] };
  return { start: { features: new Map(), replay } } as unknown as Recording;
}

test("the definitions used in any frame give the files, each once", () => {
  const use = new UseCollector();
  use.add(frame([1], [LIVE | 0]));
  use.add(frame([1, 0], [0 | 1]));
  const result = use.result(recording(["a.s3o", "b.s3o"], ["rock.s3o", "dead.s3o"]));
  assert.deepEqual(result.unitDefs, [0, 1]);
  assert.deepEqual(result.featureDefs, [0]);
  assert.deepEqual([...result.files.keys()].sort(), [
    "objects3d/a.s3o",
    "objects3d/b.s3o",
    "objects3d/rock.s3o",
  ]);
});
