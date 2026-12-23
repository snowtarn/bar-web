// The units' details as columns. In them frame 0 is the state at the chunk's start and the chunk's
// own frames count from 1.
import { CommandRecord } from "../../../../../renderer/ts/scene/dist/interface.js";
import { wordsOf } from "../../../../../renderer/ts/stream/src/format/words.ts";
import type {
  ColumnWriter,
  PlanOf,
} from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import {
  DETAIL_FIELDS,
  DETAIL_WORDS,
  ORDER,
  ORDER_WORDS,
  PLACE,
} from "../../../../../renderer/ts/stream/src/format7/details.ts";
import {
  type DetailsFrame,
  DetailsState,
} from "../../../../../renderer/ts/stream/src/tracks/details-track.ts";
import type { Approximation } from "./approximation.ts";
import { EntriesCollector } from "./entry-columns.ts";
import { putNames } from "./known-columns.ts";
import { Rows } from "./rows.ts";

const NUMBERS = CommandRecord.params / 4;
const COUNT = CommandRecord.paramCount / 4;

/** What becomes of a unit's orders in a frame. */
interface Change {
  frame: number;
  unit: number;
  done: number;
  kept: number;
  added: Uint32Array;
}

export class DetailsCollector {
  private readonly state = new DetailsState();
  private readonly entries: EntriesCollector;
  private readonly place: number;
  private changes: Change[] = [];
  private readonly orders = new Map<number, Uint32Array>(); // by unit
  private slot = 0;

  constructor(planOf: PlanOf, a: Approximation) {
    this.entries = new EntriesCollector("detail", DETAIL_FIELDS, planOf, "type");
    this.place = a.orderPlace;
  }

  start(): void {
    this.entries.start();
    this.changes = [];
    this.orders.clear();
    this.slot = 0;
    this.note(this.state.asChanges(0));
  }

  add(f: DetailsFrame): void {
    this.state.apply(f);
    this.note(f);
  }

  private note(f: DetailsFrame): void {
    for (const u of f.units) this.noteUnit(u.id, wordsOf(u.bytes));
    for (const id of f.gone) {
      this.entries.remove(id, this.slot);
      this.orders.delete(id);
    }
    this.slot++;
  }

  private noteUnit(id: number, words: Uint32Array): void {
    this.entries.set(id, words.subarray(0, DETAIL_WORDS), this.slot, this.slot - 1);
    const before = this.orders.get(id) ?? new Uint32Array(0);
    const now = this.rounded(words.subarray(DETAIL_WORDS));
    this.orders.set(id, now);
    const done = doneOf(before, now);
    const left = before.subarray(done * ORDER_WORDS);
    const kept = Math.floor(alike(left, now) / ORDER_WORDS);
    if (done === 0 && kept * ORDER_WORDS === now.length && before.length === now.length) return;
    const added = now.subarray(kept * ORDER_WORDS);
    this.changes.push({ frame: this.slot, unit: id, done, kept, added });
  }

  /** The orders with their places in whole steps. */
  private rounded(orders: Uint32Array): Uint32Array {
    const out = orders.slice();
    const floats = new Float32Array(out.buffer);
    for (let at = 0; at < out.length; at += ORDER_WORDS)
      if ((out[at + COUNT] as number) >= PLACE)
        for (let k = at + NUMBERS; k < at + NUMBERS + PLACE; k++)
          floats[k] = Math.round((floats[k] as number) / this.place) * this.place;
    return out;
  }

  finish(c: ColumnWriter): void {
    const rows = this.entries.finish(c);
    c.put(
      "detail.unit",
      rows.map((r) => r.key),
    );
    const rowOf = rowsBy(rows);
    const column = (name: string, of: (x: Change) => number) =>
      c.put(`orders.${name}`, this.changes.map(of));
    column("frame", (x) => x.frame);
    column("row", rowOf);
    column("done", (x) => x.done);
    column("kept", (x) => x.kept);
    column("added", (x) => x.added.length / ORDER_WORDS);
    const added = new Rows(ORDER);
    for (const x of this.changes)
      for (let at = 0; at < x.added.length; at += ORDER_WORDS)
        added.add(0, withPlace(x.added.subarray(at, at + ORDER_WORDS)));
    added.put(c);
    putNames(c, this.state.names);
  }
}

/** A unit's row in the frame of a change: the latest one until then, as an id can be used again. */
function rowsBy(rows: { key: number; from: number }[]): (x: Change) => number {
  const oldestFirst = rows.map((r, row) => ({ ...r, row })).sort((a, b) => a.from - b.from);
  const byUnit = Map.groupBy(oldestFirst, (r) => r.key);
  return (x) => byUnit.get(x.unit)?.findLast((r) => r.from < x.frame)?.row as number;
}

/** An order as ORDER has it: its place apart from other numbers. */
function withPlace(order: Uint32Array): Uint32Array {
  const out = new Uint32Array(ORDER.words);
  out.set(order);
  if ((order[COUNT] as number) < PLACE) return out;
  out.set(order.subarray(NUMBERS, NUMBERS + PLACE), ORDER_WORDS);
  out.fill(0, NUMBERS, NUMBERS + PLACE);
  return out;
}

/** How many orders were done since: the fewest to drop so that the rest begins the new ones. */
function doneOf(before: Uint32Array, now: Uint32Array): number {
  const count = before.length / ORDER_WORDS;
  for (let done = 0; done < count; done++) {
    const left = before.subarray(done * ORDER_WORDS);
    if (now.length > 0 && alike(left, now) === Math.min(left.length, now.length)) return done;
  }
  return 0;
}

/** How many words two lists begin with alike. */
function alike(a: Uint32Array, b: Uint32Array): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}
