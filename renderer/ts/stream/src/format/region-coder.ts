// Regions rewritten whole under their own sequence (builders at work, team
// states, players, team statistics, game events) in the stored format, both ways, exactly: a
// region is a header and a list of records; each record is matched with the
// region's previous write (by its key word, such as a builder's unit id, or by
// its place), and only its words that changed are stored, as the difference of
// their bits (a float that changes a little keeps its exponent, so the
// difference is small). The header's words are stored XOR the previous ones.
import { REGION_FIELDS } from "../block/block-layout.ts";
import type { RegionWrite } from "./chunk.ts";
import type { ColumnSink, ColumnSource } from "./chunk-columns.ts";
import { unzigzag, zigzag } from "./columns.ts";

interface RegionSchema {
  headerWords: number;
  countWord: number; // the header word with the number of records
  key: number | null; // the record word records are matched by (null: their place)
}

// By REGION_FIELDS index (docs/snapshot.md: builders, team states, players,
// team statistics, the game event log).
const SCHEMAS: RegionSchema[] = [
  { headerWords: 8, countWord: 2, key: 0 },
  { headerWords: 8, countWord: 2, key: null },
  { headerWords: 4, countWord: 1, key: 0 },
  { headerWords: 8, countWord: 2, key: null },
  { headerWords: 8, countWord: 1, key: null },
];

if (SCHEMAS.length !== REGION_FIELDS.length) throw new Error("a region without a schema");

// The previous write's records by key (or place).
function recordsByKey(words: Uint32Array | undefined, s: RegionSchema, recordWords: number) {
  const out = new Map<number, number>(); // key -> first word
  if (!words || recordWords === 0) return out;
  const n = Math.floor((words.length - s.headerWords) / recordWords);
  for (let i = 0; i < n; i++) {
    const at = s.headerWords + i * recordWords;
    out.set(s.key === null ? i : (words[at + s.key] as number), at);
  }
  return out;
}

const MAX_RECORD_WORDS = 31; // a record's changed words are a 32-bit mask

function recordWordsOf(words: Uint32Array, s: RegionSchema): number {
  const count = words[s.countWord] as number;
  const n = count === 0 ? 0 : (words.length - s.headerWords) / count;
  if (!Number.isInteger(n) || n > MAX_RECORD_WORDS)
    throw new Error(`region of ${words.length} words with ${count} records`);
  return n;
}

class RegionCoder {
  protected readonly last = new Map<number, Uint32Array>();
}

export class RegionEncoder extends RegionCoder {
  encode(writes: RegionWrite[], cols: ColumnSink): void {
    cols.count(writes.length);
    for (const r of writes) this.region(r, cols);
  }

  private region(r: RegionWrite, cols: ColumnSink): void {
    const s = SCHEMAS[r.region] as RegionSchema;
    const before = this.last.get(r.region);
    const w = r.words;
    cols.push("region.meta", r.region);
    cols.push("region.meta", w.length);
    for (let k = 0; k < s.headerWords; k++)
      cols.push("region.header", ((w[k] as number) ^ (before?.[k] ?? 0)) >>> 0);
    const recordWords = recordWordsOf(w, s);
    const old = recordsByKey(before, s, recordWords);
    let lastKey = 0;
    for (let at = s.headerWords; at < w.length; at += recordWords) {
      const key = s.key === null ? 0 : (w[at + s.key] as number);
      if (s.key !== null) cols.push("region.key", zigzag(key - lastKey));
      lastKey = key;
      const from = s.key === null ? old.get((at - s.headerWords) / recordWords) : old.get(key);
      this.record(w, at, recordWords, before, from, cols);
    }
    this.last.set(r.region, w);
  }

  private record(
    w: Uint32Array,
    at: number,
    n: number,
    before: Uint32Array | undefined,
    from: number | undefined,
    cols: ColumnSink,
  ): void {
    let mask = 0;
    const diffs: number[] = [];
    for (let k = 0; k < n; k++) {
      const old = from === undefined ? 0 : (before?.[from + k] as number);
      const value = w[at + k] as number;
      if (value === old) continue;
      mask |= 1 << k;
      diffs.push(zigzag((value - old) | 0));
    }
    cols.push("region.mask", mask);
    for (const d of diffs) cols.push("region.values", d);
  }
}

export class RegionDecoder extends RegionCoder {
  decode(cols: ColumnSource): RegionWrite[] {
    const n = cols.count();
    const out: RegionWrite[] = [];
    for (let i = 0; i < n; i++) out.push(this.region(cols));
    return out;
  }

  private region(cols: ColumnSource): RegionWrite {
    const region = cols.next("region.meta");
    const w = new Uint32Array(cols.next("region.meta"));
    const s = SCHEMAS[region] as RegionSchema;
    const before = this.last.get(region);
    for (let k = 0; k < s.headerWords; k++)
      w[k] = (cols.next("region.header") ^ (before?.[k] ?? 0)) >>> 0;
    const recordWords = recordWordsOf(w, s);
    const old = recordsByKey(before, s, recordWords);
    let key = 0;
    for (let at = s.headerWords; at < w.length; at += recordWords) {
      if (s.key !== null) key += unzigzag(cols.next("region.key"));
      const from = s.key === null ? old.get((at - s.headerWords) / recordWords) : old.get(key);
      const mask = cols.next("region.mask");
      for (let k = 0; k < recordWords; k++) {
        const o = from === undefined ? 0 : (before?.[from + k] as number);
        w[at + k] = ((mask >>> k) & 1) === 1 ? (o + unzigzag(cols.next("region.values"))) >>> 0 : o;
      }
    }
    this.last.set(region, w);
    return { region, words: w };
  }
}
