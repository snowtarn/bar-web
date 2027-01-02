// The units' details from a chunk's columns: what a click on a unit shows. A row is a unit;
// its orders are kept apart, as what becomes of them: how many are done, how many of the rest
// stay, and those that follow them.
import { CommandRecord, DetailsAnswer } from "../../../scene/dist/interface.js";
import type { DefNames, DetailsFrame, UnitDetails } from "../tracks/details-track.ts";
import type { StateReader } from "../tracks/track-file.ts";
import type { ColumnReader } from "./columns.ts";
import { EntriesReader } from "./entries.ts";
import { readNames } from "./names.ts";
import { type Field, type FieldType, readAll, startsOf, type Table } from "./records.ts";

const A = DetailsAnswer;
const at = (offset: number) => offset - A.status; // details are kept from the status on
export const DETAIL_WORDS = at(A.humanName) / 4;
export const ORDER_WORDS = CommandRecord.bytes / 4;

const field = (name: string, offset: number, type: FieldType): Field => ({
  name,
  at: at(offset),
  type,
});

/** By their bit in `detail.now.fields`: the list only grows. */
export const DETAIL_FIELDS: Field[] = [
  field("status", A.status, "u32"),
  field("type", A.unitDefId, "u16"),
  field("team", A.team, "u8"),
  field("flags", A.flags, "u8"),
  field("health", A.health, "f32"),
  field("maxHealth", A.maxHealth, "f32"),
  field("experience", A.experience, "f32"),
  field("built", A.buildProgress, "f32"),
  field("paralysis", A.paralyzeDamage, "f32"),
  field("metalMade", A.resources, "f32"),
  field("metalUsed", A.resources + 4, "f32"),
  field("energyMade", A.resources + 8, "f32"),
  field("energyUsed", A.resources + 12, "f32"),
  field("builds", A.buildeeId, "u32"),
  field("buildsType", A.buildeeDefId, "u16"),
  field("buildsBuilt", A.buildeeProgress, "f32"),
  field("orders", A.commandCount, "u32"),
  field("ordersHere", A.commandsWritten, "u32"),
  field("rally", A.rallyCount, "u32"),
  field("rallyHere", A.rallyWritten, "u32"),
  field("shieldPercent", A.shieldPercent, "u32"),
  field("reloadFrom", A.reloadFrom, "u32"),
  field("reloadUntil", A.reloadUntil, "u32"),
];

const PARAMS = CommandRecord.params;

/** The orders that are added: those with a place have it in x, y, z, others their numbers in p. */
export const ORDER: Table = {
  name: "order",
  words: ORDER_WORDS + 3,
  by: "what",
  fields: [
    { name: "what", at: CommandRecord.id, type: "u32" },
    { name: "options", at: CommandRecord.options, type: "u32" },
    { name: "numbers", at: CommandRecord.paramCount, type: "u32" },
    ...[0, 1, 2, 3, 4].map((k): Field => ({ name: `p${k}`, at: PARAMS + 4 * k, type: "f32" })),
    ...["x", "y", "z"].map(
      (name, k): Field => ({
        name,
        at: CommandRecord.bytes + 4 * k,
        type: "f32",
      }),
    ),
  ],
};

/** An order with this many numbers or more starts with a place. */
export const PLACE = 3;

/** The orders of every unit, from what becomes of them. */
class OrdersReader {
  private readonly starts: Uint32Array;
  private readonly rows: Uint32Array;
  private readonly done: Uint32Array;
  private readonly kept: Uint32Array;
  private readonly added: Uint32Array;
  private readonly orders: Uint32Array;
  private next = 0; // the first added one not taken yet
  private readonly held = new Map<number, Uint32Array>(); // by row

  constructor(c: ColumnReader, frames: number) {
    this.starts = startsOf(c.values("orders.frame"), frames);
    const column = (name: string) => c.values(`orders.${name}`);
    this.rows = column("row");
    this.done = column("done");
    this.kept = column("kept");
    this.added = column("added");
    this.orders = withPlaces(readAll(c, ORDER));
  }

  /** Goes on to frame `t`; the rows whose orders change. */
  change(t: number): number[] {
    const changed: number[] = [];
    for (let i = this.starts[t] as number; i < (this.starts[t + 1] as number); i++) {
      const row = this.rows[i] as number;
      this.held.set(row, this.changed(i, this.of(row)));
      changed.push(row);
    }
    return changed;
  }

  private changed(i: number, before: Uint32Array): Uint32Array {
    const from = (this.done[i] as number) * ORDER_WORDS;
    const kept = before.subarray(from, from + (this.kept[i] as number) * ORDER_WORDS);
    const end = this.next + (this.added[i] as number) * ORDER_WORDS;
    const added = this.orders.subarray(this.next, end);
    const out = new Uint32Array(kept.length + added.length);
    out.set(kept);
    out.set(added, kept.length);
    this.next += added.length;
    return out;
  }

  of(row: number): Uint32Array {
    return this.held.get(row) ?? new Uint32Array(0);
  }
}

/** The interface's records: a place is the first three numbers. */
function withPlaces(rows: Uint32Array): Uint32Array {
  const n = rows.length / ORDER.words;
  const out = new Uint32Array(n * ORDER_WORDS);
  for (let i = 0; i < n; i++) {
    const row = rows.subarray(i * ORDER.words, (i + 1) * ORDER.words);
    out.set(row.subarray(0, ORDER_WORDS), i * ORDER_WORDS);
    if ((row[CommandRecord.paramCount / 4] as number) >= PLACE)
      out.set(row.subarray(ORDER_WORDS), i * ORDER_WORDS + PARAMS / 4);
  }
  return out;
}

class DetailsReader {
  private readonly entries: EntriesReader;
  private readonly orders: OrdersReader;
  private readonly units: Uint32Array;
  private readonly names: DefNames[];

  constructor(c: ColumnReader, frames: number) {
    this.entries = new EntriesReader(c, "detail", DETAIL_FIELDS, DETAIL_WORDS);
    this.units = c.values("detail.unit");
    this.names = readNames(c);
    this.orders = new OrdersReader(c, frames);
  }

  next(slot: number, frame: number): DetailsFrame {
    const coming = this.entries.coming(slot - 1);
    const rows = new Set([...coming, ...this.entries.next(slot), ...this.orders.change(slot)]);
    const gone = slot === 0 ? [] : this.entries.going(slot);
    return {
      frame,
      units: [...rows].map((row) => this.unit(row)),
      gone: gone.map((row) => this.units[row] as number),
      // with the state, and for a player that plays on into the chunk with its first frame
      ...(slot <= 1 && this.names.length > 0 ? { names: this.names } : {}),
    };
  }

  private unit(row: number): UnitDetails {
    const orders = this.orders.of(row);
    const words = new Uint32Array(DETAIL_WORDS + orders.length);
    words.set(this.entries.record(row));
    words.set(orders, DETAIL_WORDS);
    return { id: this.units[row] as number, bytes: new Uint8Array(words.buffer) };
  }
}

/** In the columns frame 0 is the state at the chunk's start; its own frames count from 1. */
export function detailsReader(
  c: ColumnReader,
  firstFrame: number,
  count: number,
): StateReader<DetailsFrame> {
  const details = new DetailsReader(c, count + 1);
  let slot = 0;
  const next = (): DetailsFrame => {
    if (slot > count) throw new Error("the details are read past the chunk's end");
    return details.next(slot, firstFrame - 1 + slot++);
  };
  return { firstFrame, count, start: next(), next };
}
