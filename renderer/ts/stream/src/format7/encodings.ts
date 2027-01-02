// How a column's 32-bit values become bytes. A column's encoding is a name of one or two words: how
// the values are made small first (nothing, `signed`, `delta`), then how they are laid out:
//   signed  the value is a signed number: small negative ones become small too (zigzag)
//   delta   what is stored of a value is its signed difference from the value before it
//   varint  seven bits a byte, small numbers in one byte
//   planes  all lowest bytes, then the next ones...; a plane of one value is stored once
//   runs    each value once with how often it comes in a row
// A new encoding gets a new name; a reader leaves out a column whose encoding it does not know.
import { ByteSink, ByteSource } from "../format/bytes.ts";

type Layout = {
  write(sink: ByteSink, values: Uint32Array): void;
  read(source: ByteSource, count: number): Uint32Array;
};

const varint: Layout = {
  write: (sink, values) => {
    for (let i = 0; i < values.length; i++) sink.varint(values[i] as number);
  },
  read: (source, count) => {
    if (count > source.left) throw new Error(`${count} numbers in ${source.left} bytes`);
    const out = new Uint32Array(count);
    for (let i = 0; i < count; i++) out[i] = source.varint();
    return out;
  },
};

const runs: Layout = {
  write: (sink, values) => {
    for (let from = 0; from < values.length; ) {
      let to = from + 1;
      while (to < values.length && values[to] === values[from]) to++;
      sink.varint(values[from] as number);
      sink.varint(to - from);
      from = to;
    }
  },
  read: (source, count) => {
    const out = new Uint32Array(count);
    for (let from = 0; from < count; ) {
      const value = source.varint();
      const to = from + source.varint();
      if (to === from || to > count) throw new Error("a run that does not fit its column");
      out.fill(value, from, to);
      from = to;
    }
    return out;
  },
};

const PLANES = 4;
const planeOf = (values: Uint32Array, p: number): Uint8Array =>
  Uint8Array.from(values, (v) => v >>> (8 * p));
const isConstant = (plane: Uint8Array): boolean => plane.every((b) => b === plane[0]);

// First a byte that says which planes are stored whole, then each plane or its one value.
const planes: Layout = {
  write: (sink, values) => {
    if (values.length === 0) return;
    const all = Array.from({ length: PLANES }, (_, p) => planeOf(values, p));
    const whole = all.map((plane) => !isConstant(plane));
    sink.varint(whole.reduce((mask, w, p) => mask | (w ? 1 << p : 0), 0));
    all.forEach((plane, p) => {
      sink.raw(whole[p] ? plane : plane.subarray(0, 1));
    });
  },
  read: (source, count) => {
    const out = new Uint32Array(count);
    if (count === 0) return out;
    const whole = source.varint();
    for (let p = 0; p < PLANES; p++) {
      const isWhole = ((whole >>> p) & 1) === 1;
      const plane = source.raw();
      if (plane.length !== (isWhole ? count : 1)) throw new Error("a plane of another length");
      if (isWhole) addPlane(out, plane, 8 * p);
      else if (plane[0] !== 0) addConstant(out, plane[0] as number, 8 * p);
    }
    return out;
  },
};

function addPlane(out: Uint32Array, plane: Uint8Array, shift: number): void {
  for (let i = 0; i < out.length; i++)
    out[i] = (out[i] as number) | ((plane[i] as number) << shift);
}

function addConstant(out: Uint32Array, value: number, shift: number): void {
  const bits = value << shift;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] as number) | bits;
}

type Change = {
  there(values: Uint32Array): Uint32Array;
  back(values: Uint32Array): Uint32Array; // in place
};

const zigzag = (v: number): number => (v << 1) ^ (v >> 31);
const unzigzag = (v: number): number => (v >>> 1) ^ -(v & 1);

const signed: Change = {
  there: (values) => values.map((v) => zigzag(v | 0)),
  back: (values) => {
    for (let i = 0; i < values.length; i++) values[i] = unzigzag(values[i] as number);
    return values;
  },
};

const delta: Change = {
  there: (values) =>
    values.map((v, i) => zigzag((v - (i === 0 ? 0 : (values[i - 1] as number))) | 0)),
  back: (values) => {
    let last = 0;
    for (let i = 0; i < values.length; i++) {
      last = (last + unzigzag(values[i] as number)) | 0;
      values[i] = last;
    }
    return values;
  },
};

const LAYOUTS: Record<string, Layout> = { varint, runs, planes };
const CHANGES: Record<string, Change> = { signed, delta };

export type Encoding =
  | "varint"
  | "runs"
  | "planes"
  | "signed varint"
  | "signed planes"
  | "signed runs"
  | "delta varint"
  | "delta planes"
  | "delta runs";

function partsOf(encoding: string): { change: Change | undefined; layout: Layout | undefined } {
  const [first = "", second, ...more] = encoding.split(" ");
  if (second === undefined) return { change: undefined, layout: LAYOUTS[first] };
  const change = CHANGES[first];
  return { change, layout: change && more.length === 0 ? LAYOUTS[second] : undefined };
}

export const isKnownEncoding = (encoding: string): boolean =>
  partsOf(encoding).layout !== undefined;

export function encodeValues(encoding: Encoding, values: Uint32Array): Uint8Array {
  const { change, layout } = partsOf(encoding);
  const sink = new ByteSink();
  layout?.write(sink, change ? change.there(values) : values);
  return sink.bytes();
}

export function decodeValues(encoding: string, bytes: Uint8Array, count: number): Uint32Array {
  const { change, layout } = partsOf(encoding);
  if (!layout) throw new Error(`unknown encoding ${encoding}`);
  const values = layout.read(new ByteSource(bytes), count);
  return change ? change.back(values) : values;
}
