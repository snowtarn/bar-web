// Damage to a recording's files, by a seeded chance: the same seed, the same damage.
import { ByteSink, ByteSource } from "../format/bytes.ts";
import type { ColumnInfo } from "../format7/columns.ts";
import { decodeValues, type Encoding, encodeValues } from "../format7/encodings.ts";

/** Whole numbers below `n`, one after the other (mulberry32). */
export type Chance = (n: number) => number;

export function chance(seed: number): Chance {
  let state = seed;
  return (n) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
  };
}

const ABSURD = [0, 1, 0xff, 0x1234, 0xffff, 0x10000, 0x7fffffff, 0x80000000, 0xffffffff];

export type Damage = (file: Uint8Array, chance: Chance) => Uint8Array;

export const cutShort: Damage = (file, chance) => file.slice(0, chance(file.length));

export const flipBits: Damage = (file, chance) => {
  const out = file.slice();
  for (let n = 1 + chance(4); n > 0 && out.length > 0; n--) {
    const at = chance(out.length);
    out[at] = (out[at] as number) ^ (1 << chance(8));
  }
  return out;
};

/** A file whose columns are as they should be but for absurd numbers in one of them. */
export const absurdNumbers =
  (schema: ColumnInfo[]): Damage =>
  (file, chance) => {
    const columns = columnsOf(file);
    const hurt = columns[chance(columns.length)];
    if (!hurt) return file;
    const encoding = schema[hurt.place]?.encoding as Encoding;
    const values = decodeValues(encoding, hurt.bytes, hurt.count);
    const everywhere = chance(4) === 0;
    const absurd = ABSURD[chance(ABSURD.length)] as number;
    if (everywhere) values.fill(absurd);
    else values[chance(values.length)] = absurd;
    hurt.bytes = encodeValues(encoding, values);
    return fileOf(columns);
  };

interface Column {
  place: number;
  count: number;
  bytes: Uint8Array;
}

function columnsOf(file: Uint8Array): Column[] {
  const source = new ByteSource(file);
  const out: Column[] = [];
  while (!source.done)
    out.push({ place: source.varint(), count: source.varint(), bytes: source.raw() });
  return out;
}

function fileOf(columns: Column[]): Uint8Array {
  const sink = new ByteSink();
  for (const { place, count, bytes } of columns) {
    sink.varint(place);
    sink.varint(count);
    sink.raw(bytes);
  }
  return sink.bytes();
}
