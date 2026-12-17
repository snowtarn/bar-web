// A segment's columns by name: one column per stored field, in a
// fixed order that both sides derive from the record sizes, plus the small
// counts as varints. Coders push to and read from named columns; each column
// is stored as four byte planes (columns.ts).
import { ByteSink, ByteSource, type PlaneCursor, WordColumn } from "./columns.ts";

export interface Words {
  unit: number;
  piece: number;
  projectile: number;
  event: number;
  feature: number;
}

const SERIES = ["entity", "comps", "comp", "frames"]; // segment-series.ts
const UNIT = ["id", ...SERIES, "defTeamFlags", "x", "y", "z", "q", "health", "build"];
const PIECE = ["id", "meta", "countDef", "entry", ...SERIES, "offset", "angle", "flags"];
const REGION = ["meta", "header", "key", "mask", "values"];

const named = (kind: string, names: string[]) => names.map((n) => `${kind}.${n}`);
const words = (kind: string, n: number, from = 0) =>
  Array.from({ length: n - from }, (_, k) => `${kind}.w${k + from}`);

// Every column's name, in the order they are stored.
export function columnNames(w: Words): string[] {
  return [
    ...named("unit", UNIT),
    ...named("piece", PIECE),
    "projectile.header",
    "projectile.slot",
    ...words("projectile", w.projectile, 1),
    ...words("event", w.event),
    "feature.header",
    "feature.slot",
    ...words("feature", w.feature, 1),
    ...named("region", REGION),
  ];
}

export class ColumnSink {
  readonly counts = new ByteSink();
  private readonly columns = new Map<string, WordColumn>();

  constructor(names: string[]) {
    for (const name of names) this.columns.set(name, new WordColumn());
  }

  column(name: string): WordColumn {
    const c = this.columns.get(name);
    if (!c) throw new Error(`no column ${name}`);
    return c;
  }

  push(name: string, value: number): void {
    this.column(name).push(value);
  }

  count(n: number): void {
    this.counts.varint(n);
  }

  encode(sink: ByteSink): void {
    sink.raw(this.counts.bytes());
    for (const c of this.columns.values()) sink.words(c.values());
  }
}

export class ColumnSource {
  readonly counts: ByteSource;
  private readonly columns = new Map<string, PlaneCursor>();

  constructor(bytes: Uint8Array, names: string[]) {
    const source = new ByteSource(bytes);
    this.counts = new ByteSource(source.raw());
    for (const name of names) this.columns.set(name, source.planes());
  }

  column(name: string): PlaneCursor {
    const c = this.columns.get(name);
    if (!c) throw new Error(`no column ${name}`);
    return c;
  }

  next(name: string): number {
    return this.column(name).next();
  }

  count(): number {
    return this.counts.varint();
  }
}
