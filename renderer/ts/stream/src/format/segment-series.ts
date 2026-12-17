// A segment's stored values ordered by entity rather than by frame:
// for each entity (a unit id) and each of its components that stored anything
// in the segment, a mask of the segment's frames it stored a value in, and the
// values in frame order. A unit that walks for a second gives one run of its
// legs' residuals, much like another unit's of the same kind, which is what a
// compressor finds (frame by frame they were scattered among all other units).
// Layout (columns `<kind>.entity`, `.comps`, `.comp`, `.frames`, then the
// value columns that columnOf names): the number of entities, then per entity
// (ascending) its id's difference from the one before and how many of its
// components stored; per component its index's difference from the one
// before (minus 1) and its frame mask; the values of each value column in the
// order of the entities and their components.
import type { ColumnSink, ColumnSource } from "./chunk-columns.ts";
import type { PlaneCursor } from "./columns.ts";

interface Series {
  mask: number;
  values: number[];
}

export class SeriesWriter {
  private readonly names: { entity: string; comps: string; comp: string; frames: string };
  private readonly columnOf: (comp: number) => string;
  private readonly entities = new Map<number, Map<number, Series>>();

  constructor(kind: string, columnOf: (comp: number) => string) {
    this.names = {
      entity: `${kind}.entity`,
      comps: `${kind}.comps`,
      comp: `${kind}.comp`,
      frames: `${kind}.frames`,
    };
    this.columnOf = columnOf;
  }

  // A value the entity's component stored in frame `t` of the segment (in frame order).
  put(entity: number, comp: number, t: number, value: number): void {
    let comps = this.entities.get(entity);
    if (!comps) {
      comps = new Map();
      this.entities.set(entity, comps);
    }
    let s = comps.get(comp);
    if (!s) {
      s = { mask: 0, values: [] };
      comps.set(comp, s);
    }
    if (((s.mask >>> t) & 1) === 1) throw new Error(`entity ${entity} stored twice in a frame`);
    s.mask = (s.mask | (1 << t)) >>> 0;
    s.values.push(value);
  }

  // Writes the segment's series and starts the next segment.
  flush(cols: ColumnSink): void {
    const n = this.names;
    const [entity, compsColumn, compColumn, frames] = [
      cols.column(n.entity),
      cols.column(n.comps),
      cols.column(n.comp),
      cols.column(n.frames),
    ];
    const ids = [...this.entities.keys()].sort((a, b) => a - b);
    entity.push(ids.length);
    let lastId = 0;
    for (const id of ids) {
      const comps = this.entities.get(id) as Map<number, Series>;
      entity.push(id - lastId);
      lastId = id;
      compsColumn.push(comps.size);
      let lastComp = -1;
      for (const comp of [...comps.keys()].sort((a, b) => a - b)) {
        const s = comps.get(comp) as Series;
        compColumn.push(comp - lastComp - 1);
        lastComp = comp;
        frames.push(s.mask);
        const column = cols.column(this.columnOf(comp));
        for (const v of s.values) column.push(v);
      }
    }
    this.entities.clear();
  }
}

export class SeriesReader {
  private readonly firstEntry = new Map<number, number>(); // entity -> its first entry
  private readonly entryEnd: Int32Array; // per entry: the end of its entity's entries
  private readonly entityMask: Uint32Array; // per entry: the frames any of its entity's components stored in
  private readonly comp: Int32Array;
  private readonly mask: Uint32Array;
  private readonly at: Int32Array; // per entry: its next value's place in its column
  private readonly column: PlaneCursor[];
  private walk = 0;
  private walkEnd = 0;

  // Reads the segment's tables (the value columns are read in place as asked for).
  constructor(cols: ColumnSource, kind: string, columnOf: (comp: number) => string) {
    const entities = cols.next(`${kind}.entity`);
    const comps: number[] = [];
    const masks: number[] = [];
    const ends: number[] = [];
    const entityMasks: number[] = [];
    const starts: number[] = [];
    const columns: PlaneCursor[] = [];
    const used = new Map<PlaneCursor, number>();
    let id = 0;
    for (let e = 0; e < entities; e++) {
      id += cols.next(`${kind}.entity`);
      const n = cols.next(`${kind}.comps`);
      this.firstEntry.set(id, comps.length);
      let comp = -1;
      let any = 0;
      for (let i = 0; i < n; i++) {
        comp += cols.next(`${kind}.comp`) + 1;
        const mask = cols.next(`${kind}.frames`);
        const column = cols.column(columnOf(comp));
        const start = used.get(column) ?? 0;
        used.set(column, start + popcount(mask));
        any |= mask;
        comps.push(comp);
        masks.push(mask);
        starts.push(start);
        columns.push(column);
      }
      for (let i = 0; i < n; i++) {
        ends.push(comps.length);
        entityMasks.push(any);
      }
    }
    this.comp = Int32Array.from(comps);
    this.mask = Uint32Array.from(masks);
    this.at = Int32Array.from(starts);
    this.entryEnd = Int32Array.from(ends);
    this.entityMask = Uint32Array.from(entityMasks);
    this.column = columns;
  }

  // Starts reading an entity's components (ascending) for frame `t`; false if
  // none of them stored a value in that frame (every take would give null).
  begin(entity: number, t: number): boolean {
    const first = this.firstEntry.get(entity);
    if (first === undefined || (((this.entityMask[first] as number) >>> t) & 1) === 0) {
      this.walk = 0;
      this.walkEnd = 0;
      return false;
    }
    this.walk = first;
    this.walkEnd = this.entryEnd[first] as number;
    return true;
  }

  // Every value the entity (after begin) stored in frame `t`, its
  // components ascending: component j in comps[j], its value in values[j];
  // returns how many (the arrays must hold as many as the entity has components).
  storedAt(t: number, comps: Int32Array, values: Uint32Array): number {
    let n = 0;
    for (let e = this.walk; e < this.walkEnd; e++) {
      if ((((this.mask[e] as number) >>> t) & 1) === 0) continue;
      const at = this.at[e] as number;
      comps[n] = this.comp[e] as number;
      values[n] = (this.column[e] as PlaneCursor).get(at);
      this.at[e] = at + 1;
      n++;
    }
    this.walk = this.walkEnd;
    return n;
  }

  // How many components the entity (after begin) has entries for in the segment.
  get entries(): number {
    return this.walkEnd - this.walk;
  }

  // The value the entity's component stored in frame `t`, or null.
  take(comp: number, t: number): number | null {
    while (this.walk < this.walkEnd && (this.comp[this.walk] as number) < comp) this.walk++;
    if (this.walk >= this.walkEnd || this.comp[this.walk] !== comp) return null;
    const e = this.walk;
    if ((((this.mask[e] as number) >>> t) & 1) === 0) return null;
    const value = (this.column[e] as PlaneCursor).get(this.at[e] as number);
    this.at[e] = (this.at[e] as number) + 1;
    return value;
  }
}

function popcount(v: number): number {
  let n = 0;
  for (let x = v >>> 0; x !== 0; x &= x - 1) n++;
  return n;
}
