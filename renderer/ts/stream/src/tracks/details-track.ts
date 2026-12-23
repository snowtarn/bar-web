// Every unit's details as a recording carries them: what a details answer
// says of a unit (status to the end of the fixed part, then its commands), taken
// every 10 frames and stored when it changed (engine/recorder/RecorderTracks.h);
// the definitions' names are in the stream's header. A chunk's details file
// holds the details of every unit alive at its start, then each frame's
// changes and the units gone, so it decodes on its own. A player answers the
// renderer's details request from it (on-request.ts).
//
// Version 2: an entry is stored against the unit's previous one in the chunk:
// a mask of the fixed part's words that changed; the floats (health,
// experience, resources, progress) as residuals from their prediction (the
// last value plus its last step: a build's progress grows steadily), in fixed
// steps unless the file is lossless; the other words XOR the old; the
// commands XOR the old ones after dropping the commands done since (a queue
// loses its first entries as they are carried out).
import {
  ByteSink,
  ByteSource,
  type PlaneCursor,
  unzigzag,
  WordColumn,
  zigzag,
} from "../format/columns.ts";
import type { DefNames } from "../format/header.ts";
import { decodeComponent, encodeComponent, Predictor } from "../format/predictor.ts";
import { FLOAT_BITS, floatSteps, type Quantiser } from "../format/quantise.ts";
import { wordsOf } from "../format/words.ts";
import {
  encodeTrackFile,
  readTrackHeader,
  type StateReader,
  type TrackKind,
} from "./track-file.ts";

const DETAILS_FILE: TrackKind = { name: "details", magic: 0x44535242 /* "BRSD" */, version: 2 };

export interface UnitDetails {
  id: number;
  bytes: Uint8Array; // a DetailsAnswer's bytes from `status` to its names, then its commands
}

export interface DetailsFrame {
  frame: number;
  units: UnitDetails[];
  gone: number[]; // units destroyed in this frame
  names?: DefNames[]; // of unit types, where the recording has them here and not in its header
}

export class DetailsState {
  readonly units = new Map<number, Uint8Array>();
  readonly names = new Map<number, DefNames>(); // by definition

  apply(f: DetailsFrame): void {
    for (const n of f.names ?? []) this.names.set(n.def, n);
    for (const u of f.units) this.units.set(u.id, u.bytes);
    for (const id of f.gone) this.units.delete(id);
  }

  // The whole state as changes from nothing.
  asChanges(frame: number): DetailsFrame {
    const units = [...this.units].map(([id, bytes]) => ({ id, bytes }));
    return {
      frame,
      units,
      gone: [],
      ...(this.names.size ? { names: [...this.names.values()] } : {}),
    };
  }
}

const FIXED_WORDS = 28; // status to the end of the fixed part (docs/snapshot.md, details answer)
const COMMAND_WORDS = 8;
// The fixed part's floats (word: steps per unit; a viewer sees health as a
// whole number, resources to a tenth, progress as a percentage).
const FLOAT_STEPS = new Map([
  [2, 16], // health
  [3, 16], // maxHealth
  [4, 4096], // experience
  [5, 65536], // buildProgress
  [6, 16], // paralyzeDamage
  [7, 1024], // resources: metal made
  [8, 1024], // metal used
  [9, 1024], // energy made
  [10, 1024], // energy used
  [13, 65536], // buildeeProgress
]);
const FLOAT_WORDS = [...FLOAT_STEPS.keys()];

function quantisersOf(quantised: boolean): Map<number, Quantiser> {
  return new Map(
    FLOAT_WORDS.map((k) => [k, quantised ? floatSteps(FLOAT_STEPS.get(k) as number) : FLOAT_BITS]),
  );
}

// The commands of `old` that were done since: how many to drop from its front
// so that the rest starts the new list (0 when none fits).
function commandsDone(old: Uint32Array, words: Uint32Array): number {
  const oldCount = Math.max(0, (old.length - FIXED_WORDS) / COMMAND_WORDS);
  const count = Math.max(0, (words.length - FIXED_WORDS) / COMMAND_WORDS);
  for (let s = 0; s < oldCount; s++) {
    const overlap = Math.min(oldCount - s, count) * COMMAND_WORDS;
    if (overlap === 0) break;
    let same = true;
    for (let k = 0; k < overlap && same; k++)
      same = words[FIXED_WORDS + k] === old[FIXED_WORDS + s * COMMAND_WORDS + k];
    if (same) return s;
  }
  return 0;
}

// What both sides hold of each unit's details in a chunk.
class DetailsCoder {
  protected readonly last = new Map<number, Uint32Array>();
  protected readonly floats = new Predictor(FLOAT_WORDS.length);
  protected readonly q: Map<number, Quantiser>;
  protected readonly slot = new Map(FLOAT_WORDS.map((k, i) => [k, i]));

  constructor(quantised: boolean) {
    this.q = quantisersOf(quantised);
  }

  protected forget(id: number): void {
    this.last.delete(id);
    this.floats.forget(id);
  }
}

class DetailsColumns extends DetailsCoder {
  readonly counts = new ByteSink();
  readonly ids = new WordColumn();
  readonly lengths = new WordColumn();
  readonly masks = new WordColumn();
  readonly fixed = new WordColumn();
  readonly floatValues = new WordColumn();
  readonly shifts = new WordColumn();
  readonly commands = new WordColumn();
  readonly gone = new WordColumn();

  frame(f: DetailsFrame): void {
    this.counts.varint(f.units.length);
    let lastId = 0;
    for (const u of [...f.units].sort((a, b) => a.id - b.id)) {
      this.ids.push(zigzag(u.id - lastId));
      lastId = u.id;
      this.unit(u.id, wordsOf(u.bytes));
    }
    this.counts.varint(f.gone.length);
    for (const id of f.gone) {
      this.gone.push(id);
      this.forget(id);
    }
  }

  private unit(id: number, words: Uint32Array): void {
    const old = this.last.get(id);
    this.lengths.push(words.length);
    let mask = 0;
    for (let k = 0; k < Math.min(FIXED_WORDS, words.length); k++) {
      const value = words[k] as number;
      const before = old?.[k] ?? 0;
      const slot = this.slot.get(k);
      if (slot !== undefined) {
        const q = this.q.get(k) as Quantiser;
        const r = encodeComponent(this.floats, q, id, slot, q.toInt(value), 0);
        if (r === null) continue;
        mask |= 1 << k;
        this.floatValues.push(zigzag(r));
      } else if (value !== before) {
        mask |= 1 << k;
        this.fixed.push((value ^ before) >>> 0);
      }
    }
    this.floats.markKnown(id);
    this.masks.push(mask);
    const shift = old ? commandsDone(old, words) : 0;
    this.shifts.push(shift);
    for (let k = FIXED_WORDS; k < words.length; k++)
      this.commands.push(((words[k] as number) ^ (old?.[k + shift * COMMAND_WORDS] ?? 0)) >>> 0);
    this.last.set(id, words);
  }

  encode(sink: ByteSink): void {
    sink.raw(this.counts.bytes());
    for (const c of this.columns()) sink.words(c.values());
  }

  private columns(): WordColumn[] {
    return [
      this.ids,
      this.lengths,
      this.masks,
      this.fixed,
      this.floatValues,
      this.shifts,
      this.commands,
      this.gone,
    ];
  }
}

// A chunk's details file: the state at its start, then frames [firstFrame, firstFrame + count).
export function encodeDetailsChunk(
  start: DetailsState,
  firstFrame: number,
  count: number,
  frames: DetailsFrame[],
  quantised = false,
): Uint8Array {
  const columns = new DetailsColumns(quantised);
  columns.frame({
    frame: firstFrame - 1,
    units: [...start.units].map(([id, bytes]) => ({ id, bytes })),
    gone: [],
  });
  return encodeTrackFile(
    DETAILS_FILE,
    { firstFrame, count },
    [quantised ? 1 : 0],
    columns,
    frames,
    (frame) => ({ frame, units: [], gone: [] }),
  );
}

class DetailsReader extends DetailsCoder {
  private readonly counts: ByteSource;
  private readonly c: PlaneCursor[];

  constructor(source: ByteSource, quantised: boolean) {
    super(quantised);
    this.counts = new ByteSource(source.raw());
    this.c = Array.from({ length: 8 }, () => source.planes());
  }

  frame(n: number): DetailsFrame {
    const [ids, , , , , , , gone] = this.c as [PlaneCursor, ...PlaneCursor[]];
    const units: UnitDetails[] = [];
    let id = 0;
    for (let u = this.counts.varint(); u > 0; u--) {
      id += unzigzag(ids.next());
      units.push({ id, bytes: new Uint8Array(this.unit(id).buffer) });
    }
    const goneIds = Array.from({ length: this.counts.varint() }, () =>
      (gone as PlaneCursor).next(),
    );
    for (const g of goneIds) this.forget(g);
    return { frame: n, units, gone: goneIds };
  }

  private unit(id: number): Uint32Array {
    const [, lengths, masks, fixed, floatValues, shifts, commands] = this.c as PlaneCursor[];
    const old = this.last.get(id);
    const words = new Uint32Array((lengths as PlaneCursor).next());
    const mask = (masks as PlaneCursor).next();
    for (let k = 0; k < Math.min(FIXED_WORDS, words.length); k++) {
      const stored = ((mask >>> k) & 1) === 1;
      const slot = this.slot.get(k);
      if (slot !== undefined) {
        const q = this.q.get(k) as Quantiser;
        const r = stored ? unzigzag((floatValues as PlaneCursor).next()) : null;
        words[k] = q.fromInt(decodeComponent(this.floats, q, id, slot, r));
      } else {
        const before = old?.[k] ?? 0;
        words[k] = stored ? ((fixed as PlaneCursor).next() ^ before) >>> 0 : before;
      }
    }
    this.floats.markKnown(id);
    const shift = (shifts as PlaneCursor).next();
    for (let k = FIXED_WORDS; k < words.length; k++)
      words[k] = ((commands as PlaneCursor).next() ^ (old?.[k + shift * COMMAND_WORDS] ?? 0)) >>> 0;
    this.last.set(id, words);
    return words;
  }
}

export function detailsChunkReader(bytes: Uint8Array): StateReader<DetailsFrame> {
  const source = new ByteSource(bytes);
  const { firstFrame, count, own } = readTrackHeader(source, DETAILS_FILE);
  const reader = new DetailsReader(source, own[0] === 1);
  const start = reader.frame(firstFrame - 1);
  let at = 0;
  const next = () => {
    if (at >= count) throw new Error("details chunk read past its end");
    return reader.frame(firstFrame + at++);
  };
  return { firstFrame, count, start, next };
}
