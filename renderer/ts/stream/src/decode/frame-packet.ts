// A decoded frame as the worker sends it to the page: everything the frame
// publishes (its unit records, the pieces written, projectile and feature
// slots, events, regions, table changes) in one ArrayBuffer, so that it is
// transferred, not copied, and given back to be filled again (a pool of
// buffers, frame-pool.ts). The page writes it into its block (block-writer.ts);
// the worker holds no block. Unpacked frames are views into the buffer.
import type { TableChange } from "../block/block-writer.ts";
import type { PieceUpdate, RegionWrite, SlotWrite, StreamFrame } from "../format/frame.ts";

export interface Packet {
  frame: StreamFrame;
  tables: TableChange[];
}

const HEADER_WORDS = 16;
const H = {
  used: 0, // bytes of the buffer in use
  frame: 1,
  unitCount: 2,
  unitWords: 3,
  pieces: 4,
  projectiles: 5,
  projectileWords: 6,
  eventWords: 7,
  featureHeader: 8, // 1 when the frame has one
  features: 9,
  featureWords: 10,
  regions: 11,
  tables: 12,
  projectileHeader: 13, // three words
};

// The words the frame takes.
export function packetWords(f: StreamFrame, tables: TableChange[]): number {
  let n = HEADER_WORDS + 2 + f.units.length + f.events.length;
  for (const p of f.pieces) n += 4 + p.records.length;
  for (const s of f.projectiles) n += 1 + s.words.length;
  for (const s of f.features) n += 1 + s.words.length;
  for (const r of f.regions) n += 2 + r.words.length;
  for (const t of tables) n += 4 + Math.ceil(t.bytes.length / 4);
  return n;
}

class Writer {
  at = HEADER_WORDS;
  readonly u32: Uint32Array;

  constructor(u32: Uint32Array) {
    this.u32 = u32;
  }

  word(v: number): void {
    this.u32[this.at++] = v >>> 0;
  }

  words(v: Uint32Array): void {
    this.u32.set(v, this.at);
    this.at += v.length;
  }
}

// Packs the frame into `buffer` (at least packetWords * 4 bytes).
export function packFrame(buffer: ArrayBuffer, f: StreamFrame, tables: TableChange[]): void {
  const u32 = new Uint32Array(buffer);
  const w = new Writer(u32);
  const h = (field: number, v: number) => {
    u32[field] = v >>> 0;
  };
  h(H.frame, f.frame);
  h(H.unitCount, f.unitCount);
  h(H.unitWords, f.unitCount === 0 ? 0 : f.units.length / f.unitCount);
  h(H.pieces, f.pieces.length);
  h(H.projectiles, f.projectiles.length);
  h(H.projectileWords, f.projectiles[0]?.words.length ?? 0);
  h(H.eventWords, f.events.length);
  h(H.featureHeader, f.featureHeader ? 1 : 0);
  h(H.features, f.features.length);
  h(H.featureWords, f.features[0]?.words.length ?? 0);
  h(H.regions, f.regions.length);
  h(H.tables, tables.length);
  for (let i = 0; i < 3; i++) h(H.projectileHeader + i, f.projectileHeader[i] as number);
  w.word(f.featureHeader?.[0] ?? 0);
  w.word(f.featureHeader?.[1] ?? 0);
  w.words(f.units);
  for (let i = 0; i < f.pieces.length; i++) {
    const p = f.pieces[i] as PieceUpdate;
    w.word(p.id);
    w.word(p.countDef);
    w.word(p.entryFrame);
    w.word(p.records.length);
    w.words(p.records);
  }
  for (let i = 0; i < f.projectiles.length; i++) slot(w, f.projectiles[i] as SlotWrite);
  w.words(f.events);
  for (let i = 0; i < f.features.length; i++) slot(w, f.features[i] as SlotWrite);
  for (let i = 0; i < f.regions.length; i++) {
    const r = f.regions[i] as RegionWrite;
    w.word(r.region);
    w.word(r.words.length);
    w.words(r.words);
  }
  for (const t of tables) table(w, t);
  h(H.used, w.at * 4);
}

function slot(w: Writer, s: SlotWrite): void {
  w.word(s.slot);
  w.words(s.words);
}

function table(w: Writer, t: TableChange): void {
  w.word(t.frame);
  w.word(t.table);
  w.word(t.record);
  w.word(t.bytes.length);
  const padded = new Uint8Array(Math.ceil(t.bytes.length / 4) * 4);
  padded.set(t.bytes);
  w.words(new Uint32Array(padded.buffer));
}

// The bytes of the buffer the packet uses.
export const packetBytes = (buffer: ArrayBuffer) => new Uint32Array(buffer, 0, 1)[0] as number;

class Reader {
  at = HEADER_WORDS;
  readonly u32: Uint32Array;

  constructor(u32: Uint32Array) {
    this.u32 = u32;
  }

  word(): number {
    return this.u32[this.at++] as number;
  }

  words(n: number): Uint32Array {
    const out = this.u32.subarray(this.at, this.at + n);
    this.at += n;
    return out;
  }
}

// The packet's frame and table changes, as views into `buffer`.
export function unpackFrame(buffer: ArrayBuffer): Packet {
  const u32 = new Uint32Array(buffer, 0, packetBytes(buffer) / 4);
  const r = new Reader(u32);
  const h = (field: number) => u32[field] as number;
  const featureHeader: [number, number] = [r.word(), r.word()];
  const units = r.words(h(H.unitCount) * h(H.unitWords));
  const pieces: PieceUpdate[] = [];
  for (let i = h(H.pieces); i > 0; i--) pieces.push(piece(r));
  const projectiles = slots(r, h(H.projectiles), h(H.projectileWords));
  const events = r.words(h(H.eventWords));
  const features = slots(r, h(H.features), h(H.featureWords));
  const regions: RegionWrite[] = [];
  for (let i = h(H.regions); i > 0; i--) regions.push(region(r));
  const tables: TableChange[] = [];
  for (let i = h(H.tables); i > 0; i--) tables.push(tableOf(r));
  return {
    frame: {
      frame: h(H.frame) | 0,
      unitCount: h(H.unitCount),
      units,
      pieces,
      projectileHeader: [
        h(H.projectileHeader),
        h(H.projectileHeader + 1),
        h(H.projectileHeader + 2),
      ],
      projectiles,
      events,
      featureHeader: h(H.featureHeader) === 1 ? featureHeader : null,
      features,
      regions,
    },
    tables,
  };
}

function slots(r: Reader, count: number, words: number): SlotWrite[] {
  const out: SlotWrite[] = [];
  for (let i = 0; i < count; i++) {
    const slot = r.word();
    out.push({ slot, words: r.words(words) });
  }
  return out;
}

function piece(r: Reader): PieceUpdate {
  const id = r.word();
  const countDef = r.word();
  const entryFrame = r.word() | 0;
  return { id, countDef, entryFrame, records: r.words(r.word()) };
}

function region(r: Reader): RegionWrite {
  const region = r.word();
  return { region, words: r.words(r.word()) };
}

function tableOf(r: Reader): TableChange {
  const frame = r.word() | 0;
  const table = r.word();
  const record = r.word();
  const bytes = r.word();
  const words = r.words(Math.ceil(bytes / 4));
  return {
    frame,
    table,
    record,
    bytes: new Uint8Array(words.buffer, words.byteOffset, bytes),
  };
}
