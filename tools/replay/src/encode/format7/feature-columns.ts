// The features as columns: all of them in a world file, and in each chunk those that differ from
// that at its start and those written in its frames.
import { FeatureRecord } from "../../../../../renderer/ts/scene/dist/interface.js";
import type { ColumnWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import { isThere } from "../../../../../renderer/ts/stream/src/format7/features.ts";
import {
  ALL_FEATURES,
  CHANGED_FEATURE,
  FEATURE,
} from "../../../../../renderer/ts/stream/src/format7/tables.ts";
import type { GameFrame } from "../replay.ts";
import { Rows, toAge } from "./rows.ts";

type Features = Map<number, Uint32Array>; // by id; one that is gone leaves an empty record

export class FeaturesCollector {
  private readonly now: Features;
  private world: Features = new Map(); // as in the last world file
  private changed = new Rows(CHANGED_FEATURE);
  private written = new Rows(FEATURE);

  constructor(start: Features) {
    this.now = new Map(start);
  }

  startWorld(c: ColumnWriter, firstFrame: number): void {
    this.world = new Map(this.now);
    const rows = new Rows(ALL_FEATURES);
    for (const [id, words] of sorted(this.now))
      if (isThere(words)) put(rows, 0, id, words, firstFrame);
    rows.put(c);
  }

  start(firstFrame: number): void {
    this.changed = new Rows(CHANGED_FEATURE);
    this.written = new Rows(FEATURE);
    for (const [id, words] of sorted(this.now))
      if (words !== this.world.get(id)) put(this.changed, 0, id, words, firstFrame);
  }

  add(f: GameFrame, t: number): void {
    for (const s of f.features) {
      this.now.set(s.slot, s.words);
      put(this.written, t, s.slot, s.words, f.frame);
    }
  }

  finish(c: ColumnWriter): void {
    this.changed.put(c);
    this.written.putFramed(c);
  }
}

const sorted = (features: Features) => [...features].sort((a, b) => a[0] - b[0]);

function put(rows: Rows, t: number, id: number, words: Uint32Array, frame: number): void {
  rows.add(t, words, (own) => {
    own[0] = id;
    toAge(own, FeatureRecord.frame, frame);
  });
}
