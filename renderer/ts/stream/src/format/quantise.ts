// How the stored format turns the render interface's values into integers and
// back (the adapter's lossy part): floats to a fixed step (positions in 1/16
// elmo) or kept as their exact bits, and 16-bit values (orientations, piece
// angles, health) with low bits dropped. Angles wrap around a turn. A
// quantiser with nothing dropped gives back exactly what it was given.

export interface Quantiser {
  readonly bits: number; // the integer's width (32: no wrap); wrapping quantisers wrap at 2^bits
  readonly wraps: boolean;
  toInt(word: number): number;
  fromInt(q: number): number;
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
const i32 = new Int32Array(f32.buffer);

// A float in steps of 1/scale (scale a power of two, so q / scale is exact).
export function floatSteps(scale: number): Quantiser {
  return {
    bits: 32,
    wraps: false,
    toInt: (word) => {
      u32[0] = word;
      return Math.round((f32[0] as number) * scale);
    },
    fromInt: (q) => {
      f32[0] = q / scale;
      return u32[0] as number;
    },
  };
}

// A float's exact bits, as a signed integer (lossless; differences wrap at 2^32).
export const FLOAT_BITS: Quantiser = {
  bits: 32,
  wraps: true,
  toInt: (word) => {
    u32[0] = word;
    return i32[0] as number;
  },
  fromInt: (q) => q >>> 0,
};

// A signed 16-bit value with its `drop` low bits dropped (rounded), clamped to
// the 16-bit range when it comes back.
export function signed16(drop: number): Quantiser {
  const unit = 2 ** drop;
  return {
    bits: 32,
    wraps: false,
    toInt: (half) => Math.round(((half << 16) >> 16) / unit),
    fromInt: (q) => Math.max(-32768, Math.min(32767, q * unit)) & 0xffff,
  };
}

// An angle in 1/65536 of a turn with its `drop` low bits dropped: integers wrap at 2^(16 - drop).
export function angle16(drop: number): Quantiser {
  const bits = 16 - drop;
  const mask = 2 ** bits - 1;
  return {
    bits,
    wraps: true,
    toInt: (half) => Math.round((half & 0xffff) / 2 ** drop) & mask,
    fromInt: (q) => ((q & mask) << drop) & 0xffff,
  };
}

// An unsigned 16-bit fraction (health, build progress in 1/65535) with `drop`
// low bits dropped; 0 stays 0, any other value stays above 0, and 65535 stays 65535.
export function fraction16(drop: number): Quantiser {
  const unit = 2 ** drop;
  return {
    bits: 32,
    wraps: false,
    toInt: (half) => {
      const v = half & 0xffff;
      return v === 0 ? 0 : Math.max(1, Math.round(v / unit));
    },
    fromInt: (q) => (q === 0 ? 0 : Math.min(0xffff, Math.max(1, q * unit))),
  };
}

// q - p as the residual that is stored: wrapped into [-2^(bits-1), 2^(bits-1)) for wrapping quantisers.
export function residual(q: Quantiser, value: number, predicted: number): number {
  const r = value - predicted;
  if (!q.wraps) return r;
  if (q.bits === 32) return r | 0;
  // (r + half) modulo 2^bits by a mask: ToInt32 keeps an integer modulo 2^32, and bits < 32
  const half = 2 ** (q.bits - 1);
  return ((r + half) & (2 * half - 1)) - half;
}

// The value from its prediction and the stored residual (wrapped as the quantiser wraps).
export function unresidual(q: Quantiser, predicted: number, r: number): number {
  const v = predicted + r;
  if (!q.wraps) return v;
  if (q.bits === 32) return v | 0;
  // v modulo 2^bits in [0, 2^bits): a mask, since bits < 32 and ToInt32 keeps v modulo 2^32
  return v & (2 ** q.bits - 1);
}

// What a recording keeps of each field: the steps (0 drops nothing; positions
// with scale 0 keep the float's bits) and, per field, the dead zone in steps
// (a change this small is not stored).
export interface Quantisation {
  positionScale: number; // unit positions in 1/scale elmo; 0: exact
  orientationDrop: number; // low bits dropped from a unit orientation's components (1/32767)
  fractionDrop: number; // from health and build progress (1/65535)
  pieceOffsetDrop: number; // from piece translations (1/16 elmo)
  pieceAngleDrop: number; // from piece angles (1/65536 turn)
  deadZone: DeadZones;
}

interface DeadZones {
  position: number;
  orientation: number;
  fraction: number;
  pieceOffset: number;
  pieceAngle: number;
}

const NO_DEAD_ZONES: DeadZones = {
  position: 0,
  orientation: 0,
  fraction: 0,
  pieceOffset: 0,
  pieceAngle: 0,
};

export const LOSSLESS: Quantisation = {
  positionScale: 0,
  orientationDrop: 0,
  fractionDrop: 0,
  pieceOffsetDrop: 0,
  pieceAngleDrop: 0,
  deadZone: NO_DEAD_ZONES,
};

// As a list of numbers (a chunk's header), and back.
const zonesWords = (d: DeadZones) => [
  d.position,
  d.orientation,
  d.fraction,
  d.pieceOffset,
  d.pieceAngle,
];

const zonesOf = (w: (i: number) => number, at: number): DeadZones => ({
  position: w(at),
  orientation: w(at + 1),
  fraction: w(at + 2),
  pieceOffset: w(at + 3),
  pieceAngle: w(at + 4),
});

export function quantisationWords(q: Quantisation): number[] {
  return [
    q.positionScale,
    q.orientationDrop,
    q.fractionDrop,
    q.pieceOffsetDrop,
    q.pieceAngleDrop,
    ...zonesWords(q.deadZone),
  ];
}

export const QUANTISATION_WORDS = 10;

export function quantisationOf(words: ArrayLike<number>): Quantisation {
  const w = (i: number) => words[i] as number;
  return {
    positionScale: w(0),
    orientationDrop: w(1),
    fractionDrop: w(2),
    pieceOffsetDrop: w(3),
    pieceAngleDrop: w(4),
    deadZone: zonesOf(w, 5),
  };
}

export const isLossless = (q: Quantisation) => quantisationWords(q).every((value) => value === 0);

// A field's dead zone.
export const deadZoneOf = (q: Quantisation, field: keyof DeadZones): number => q.deadZone[field];
