// A chunk of a format 7 recording read as the frames the block writer publishes. What the columns
// are called and mean is in docs/recorded-stream-7.md. A chunk is read together with its world
// file (what changes slowly: the features, the ground), over which it holds what differs.
import { UnitRecord } from "../../../scene/dist/interface.js";
import type { TableChange } from "../block/block-writer.ts";
import type { FrameArena } from "../decode/frame-arena.ts";
import type { UnitsBefore } from "../decode/units-before.ts";
import type { RegionWrite, StreamFrame } from "../format/chunk.ts";
import type { ColumnReader } from "./columns.ts";
import { FeaturesReader } from "./features.ts";
import { LISTS, ListReader } from "./lists.ts";
import { MarksReader } from "./marks.ts";
import { PiecesReader } from "./pieces.ts";
import { EventsReader, ShotsReader } from "./shots.ts";
import { readTableChanges } from "./table-changes.ts";
import { UnitsReader } from "./units.ts";

const UNIT_WORDS = UnitRecord.bytes / 4;

export interface Span {
  firstFrame: number;
  frames: number;
  worldFrame: number; // that its world file counts from
}

export class ChunkReader7 {
  readonly span: Span;
  readonly tableChanges: readonly TableChange[]; // all up to the chunk's end
  private readonly units: UnitsReader;
  private readonly pieces: PiecesReader;
  private readonly shots: ShotsReader;
  private readonly events: EventsReader;
  private readonly features: FeaturesReader;
  private readonly lists: ListReader[];
  private readonly marks: MarksReader;
  private readonly regions = new Map<number, RegionWrite>(); // as last written
  private readonly arena: FrameArena | null;
  private t = -1; // the frame read last

  /** @param arena where a frame's unit records go, valid until the next frame (none: their own) */
  constructor(world: ColumnReader, c: ColumnReader, span: Span, arena: FrameArena | null = null) {
    const { firstFrame, frames } = span;
    this.span = span;
    this.arena = arena;
    this.units = new UnitsReader(c, frames);
    this.pieces = new PiecesReader(c, this.units);
    this.shots = new ShotsReader(c, firstFrame, frames);
    this.events = new EventsReader(c, firstFrame, frames);
    this.features = new FeaturesReader(world, c, span);
    this.lists = LISTS.map((l) => new ListReader(c, l));
    this.marks = new MarksReader(c);
    this.tableChanges = readTableChanges(c);
  }

  get done(): boolean {
    return this.t + 1 >= this.span.frames;
  }

  /** The next frame, as what changes in it (every unit's pieces in the chunk's first). */
  next(): StreamFrame {
    const t = this.advance();
    const projectiles = this.shots.next(t);
    const features = this.features.next(t);
    return {
      ...this.common(),
      pieces: t === 0 ? this.pieces.held(t, this.frame) : this.pieces.updates(t, this.frame),
      projectiles,
      projectileHeader: this.shots.header(),
      events: joined(this.events.of(t), features.events),
      featureHeader: features.writes.length > 0 ? [this.features.count, 0] : null,
      features: features.writes,
      regions: this.changedRegions(t),
    };
  }

  /**
   * Goes on to frame `t` and gives everything there is in it, as one frame. `before` takes the
   * units of the frames on the way that it wants.
   */
  everything(t: number, before?: UnitsBefore): StreamFrame {
    while (this.t < t) {
      this.advance();
      this.shots.next(this.t);
      this.features.next(this.t);
      this.changedRegions(this.t);
      if (before?.wants(this.frame)) before.add(this.common());
    }
    return {
      ...this.common(),
      pieces: this.pieces.held(t, this.frame),
      projectiles: this.shots.held(),
      projectileHeader: this.shots.header(),
      events: joined(this.features.eventsUpTo(t), this.events.upTo(t)),
      featureHeader: [this.features.count, 0],
      features: this.features.held(),
      regions: [...this.regions.values()],
    };
  }

  private get frame(): number {
    return this.span.firstFrame + this.t;
  }

  private advance(): number {
    if (this.done) throw new Error("chunk read past its end");
    this.t++;
    this.units.next(this.t);
    this.pieces.next(this.t);
    return this.t;
  }

  private common(): Pick<StreamFrame, "frame" | "unitCount" | "units"> {
    this.arena?.reset();
    const unitCount = this.units.alive(this.t);
    const words = unitCount * UNIT_WORDS;
    const units = this.arena ? this.arena.take(words) : new Uint32Array(words);
    this.units.write(this.t, units);
    return { frame: this.frame, unitCount, units };
  }

  private changedRegions(t: number): RegionWrite[] {
    const all = [...this.lists.map((l) => l.next(t, this.frame)), this.marks.next(this.frame)];
    const changed = all.filter((r) => r !== null);
    for (const r of changed) this.regions.set(r.region, r);
    return changed;
  }
}

function joined(a: Uint32Array, b: Uint32Array): Uint32Array {
  if (b.length === 0) return a;
  const out = new Uint32Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}
