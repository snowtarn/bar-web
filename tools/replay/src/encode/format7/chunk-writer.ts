// The chunks of a format 7 recording made of the recorder's frames, and their world files.
import type { TableChange } from "../../../../../renderer/ts/stream/src/block/block-writer.ts";
import {
  ColumnWriter,
  type SchemaWriter,
} from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import { LISTS, TEAMS } from "../../../../../renderer/ts/stream/src/format7/lists.ts";
import type { TerrainBase } from "../../../../../renderer/ts/stream/src/tracks/terrain-track.ts";
import type { GameFrame } from "../replay.ts";
import { APPROXIMATION } from "./approximation.ts";
import { DetailsCollector } from "./details-columns.ts";
import { EventsCollector, ShotsCollector } from "./effects-columns.ts";
import { FeaturesCollector } from "./feature-columns.ts";
import { GroundCollector } from "./ground-columns.ts";
import { putTableChanges } from "./known-columns.ts";
import { ListCollector, MarksCollector } from "./list-columns.ts";
import { LivesCollector } from "./lives.ts";
import { NowCollector } from "./now-columns.ts";
import { putPieces } from "./piece-columns.ts";
import { planOf } from "./plans.ts";
import { putUnits } from "./unit-columns.ts";
import { ViewCollector } from "./view-columns.ts";

/** The game before the first frame, as the chunks need it. */
export interface Start {
  features: Map<number, Uint32Array>; // by id
  heights: TerrainBase; // the map's as the reader has them
  maxUnits: number;
  allyTeams: number;
  tableChanges: readonly TableChange[]; // a list that grows with the frames given
  windKnown: boolean; // the raw recording has it
}

/** What the writer knows of the game over the chunks; the frames are given in their order. */
export class ChunkWriter {
  private readonly schema: SchemaWriter;
  private readonly lives = new LivesCollector();
  private readonly shots = new ShotsCollector();
  private readonly events = new EventsCollector();
  private readonly features: FeaturesCollector;
  private readonly ground: GroundCollector;
  private readonly view: ViewCollector;
  private readonly details: DetailsCollector;
  private readonly lists: ListCollector[];
  private readonly wind: NowCollector | null;
  private readonly marks = new MarksCollector();
  private readonly tableChanges: readonly TableChange[];
  private frames = 0; // of the open chunk

  constructor(schema: SchemaWriter, start: Start) {
    this.schema = schema;
    this.features = new FeaturesCollector(start.features);
    this.ground = new GroundCollector(start.heights);
    this.view = new ViewCollector(start.maxUnits, start.allyTeams, APPROXIMATION);
    this.details = new DetailsCollector(planOf, APPROXIMATION);
    this.lists = LISTS.map((l) => new ListCollector(l, planOf));
    this.wind = start.windKnown ? new NowCollector(TEAMS, APPROXIMATION.wind) : null;
    this.tableChanges = start.tableChanges;
  }

  /** The world file of the chunks from `firstFrame` on, before that frame is added. */
  startWorld(firstFrame: number): Uint8Array {
    const c = this.columns();
    this.features.startWorld(c, firstFrame);
    this.ground.startWorld(c);
    return c.finish();
  }

  add(f: GameFrame): void {
    if (this.frames === 0) this.start(f.frame);
    const t = this.frames++;
    this.lives.add(f);
    this.shots.add(f, t);
    this.events.add(f, t);
    this.features.add(f, t);
    this.ground.add(f, t);
    this.view.add(f.view);
    this.details.add({ ...f.details, names: f.defNames });
    for (const l of this.lists) l.add(f, t);
    this.wind?.add(f, t);
    this.marks.add(f);
  }

  private start(firstFrame: number): void {
    this.shots.start(firstFrame);
    this.events.start(firstFrame);
    this.features.start(firstFrame);
    this.ground.start();
    this.view.start();
    this.details.start();
    for (const l of this.lists) l.start();
    this.wind?.start();
  }

  /** Ends the chunk: its file. */
  finish(): Uint8Array {
    const c = this.columns();
    const lives = this.lives.finish();
    putUnits(c, lives, APPROXIMATION, this.frames);
    putPieces(c, lives, APPROXIMATION);
    this.shots.finish(c);
    this.events.finish(c);
    this.events.finishSounds(c);
    this.features.finish(c);
    this.ground.finish(c);
    for (const l of this.lists) l.finish(c);
    this.wind?.finish(c);
    this.marks.finish(c);
    putTableChanges(c, this.tableChanges);
    this.view.finish(c);
    this.details.finish(c);
    this.frames = 0;
    return c.finish();
  }

  private columns(): ColumnWriter {
    return new ColumnWriter(this.schema, planOf);
  }
}
