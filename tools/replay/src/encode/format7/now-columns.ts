// What a list's header has besides (the wind over the teams' resources) as columns: a row each time
// it is clearly another one, and one in every chunk's first frame.
import type { ColumnWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import type { List } from "../../../../../renderer/ts/stream/src/format7/lists.ts";
import type { GameFrame } from "../replay.ts";
import type { Kept } from "./approximation.ts";

interface Row {
  t: number;
  values: Float32Array;
}

export class NowCollector {
  private readonly region: number;
  private readonly now: NonNullable<List["now"]>;
  private readonly keep: Kept;
  private held: Float32Array | null = null; // what a reader has, over the chunks
  private rows: Row[] = [];

  constructor({ region, now }: Required<Pick<List, "region" | "now">>, keep: Kept) {
    this.region = region;
    this.now = now;
    this.keep = keep;
  }

  start(): void {
    this.rows = this.held ? [{ t: 0, values: this.held }] : [];
  }

  add(f: GameFrame, t: number): void {
    const write = f.regions.findLast((r) => r.region === this.region);
    if (!write) return;
    const { step } = this.keep;
    const floats = new Float32Array(write.words.buffer, write.words.byteOffset, write.words.length);
    const values = Float32Array.from(this.now.fields, (field) => floats[field.at / 4] as number);
    if (this.held && distance(values, this.held) <= this.keep.within) return;
    this.held = values.map((v) => Math.round(v / step) * step);
    if (t === 0) this.rows = [];
    this.rows.push({ t, values: this.held });
  }

  finish(c: ColumnWriter): void {
    const { name, fields } = this.now;
    c.put(
      `${name}.frame`,
      this.rows.map((r) => r.t),
    );
    for (const [k, f] of fields.entries()) {
      const values = Float32Array.from(this.rows, (r) => r.values[k] as number);
      if (values.some((v) => v !== 0)) c.putFloats(`${name}.${f.name}`, values);
    }
  }
}

const distance = (a: Float32Array, b: Float32Array) =>
  Math.hypot(...a.map((v, k) => v - (b[k] as number)));
