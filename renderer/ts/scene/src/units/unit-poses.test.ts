import assert from "node:assert/strict";
import { test } from "node:test";
import { PALETTE_FLOATS, PaletteStore } from "../models/palette-store.ts";
import type { PieceCopy } from "../reader/interface-reader.ts";
import { bytesPerCall, NO_ALLOCATION } from "../testing/alloc-meter.ts";
import { type LiveUnits, type PieceSource, UnitPoses } from "./unit-poses.ts";

// A model of two pieces: a root, and a child 5 above it.
const PARENTS = Int32Array.of(-1, 0);
const OFFSETS = Float32Array.of(0, 0, 0, 0, 5, 0);
const DEF = 3;

interface Entry {
  sequence: number;
  def: number;
  pieces: [number, number, number][]; // translations; no rotation
}

const pack = (low: number, high: number) => ((low & 0xffff) | (high << 16)) >>> 0;

// A block's piece entries, by unit id.
class FakeSource implements PieceSource {
  readonly entries = new Map<number, Entry>();
  pieceSequence(id: number): number {
    return this.entries.get(id)?.sequence ?? 0;
  }
  readPieces(id: number, into: PieceCopy): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.sequence % 2 === 1) return false;
    entry.pieces.forEach(([x, y, z], i) => {
      into.words.set([pack(x * 16, y * 16), pack(z * 16, 0), 0, 0], i * 4);
    });
    into.sequence = entry.sequence;
    into.count = entry.pieces.length;
    into.unitDefId = entry.def;
    return true;
  }
}

function units(ids: number[]): LiveUnits {
  const def = new Uint16Array(16);
  for (const id of ids) def[id] = DEF;
  return { count: ids.length, ids: Uint32Array.from(ids), def };
}

function setup() {
  const source = new FakeSource();
  const palette = new PaletteStore(256);
  const poses = new UnitPoses(source, palette, 16);
  poses.addModel(DEF, PARENTS, OFFSETS);
  // The model-space translation of piece `p` of unit `id`, previous and current.
  const translation = (id: number, p: number) => {
    const at = (poses.baseOf(id, DEF) + p) * PALETTE_FLOATS;
    return [
      [...palette.data.subarray(at + 4, at + 7)],
      [...palette.data.subarray(at + 12, at + 15)],
    ];
  };
  return { source, palette, poses, translation };
}

test("a definition's rest pose places each piece at its offset", () => {
  const { poses, translation } = setup();
  assert.equal(poses.baseOf(1, DEF), 0);
  assert.deepEqual(translation(1, 1), [
    [0, 5, 0],
    [0, 5, 0],
  ]);
});

test("a unit whose pieces were never written gets its own range in the rest pose", () => {
  const { poses, translation } = setup();
  poses.update(units([1]));
  assert.equal(poses.baseOf(1, DEF), 2);
  assert.deepEqual(translation(1, 1)[1], [0, 5, 0]);
});

test("a unit's first pieces are its previous and current pose", () => {
  const { source, poses, translation } = setup();
  source.entries.set(1, {
    sequence: 2,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  assert.deepEqual(translation(1, 1), [
    [1, 6, 0],
    [1, 6, 0],
  ]);
  assert.deepEqual([poses.stats.unitsRead, poses.stats.piecesRead], [1, 2]);
});

test("new pieces become the current pose, the old ones the previous", () => {
  const { source, poses, translation } = setup();
  source.entries.set(1, {
    sequence: 2,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  source.entries.set(1, {
    sequence: 4,
    def: DEF,
    pieces: [
      [2, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  assert.deepEqual(translation(1, 1), [
    [1, 6, 0],
    [2, 6, 0],
  ]);
});

test("a frame without changes brings the previous pose up to the current", () => {
  const { source, poses, translation } = setup();
  source.entries.set(1, {
    sequence: 2,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  source.entries.set(1, {
    sequence: 4,
    def: DEF,
    pieces: [
      [2, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  poses.update(units([1]));
  assert.deepEqual(translation(1, 1), [
    [2, 6, 0],
    [2, 6, 0],
  ]);
  assert.equal(poses.stats.unitsRead, 0);
});

test("pieces being written are read on a later frame", () => {
  const { source, poses, translation } = setup();
  source.entries.set(1, {
    sequence: 3,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  assert.deepEqual(translation(1, 1)[1], [0, 5, 0]);
  source.entries.set(1, {
    sequence: 4,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  assert.deepEqual(translation(1, 1)[1], [1, 6, 0]);
});

test("an entry for another definition leaves the unit in the rest pose", () => {
  const { source, poses, translation } = setup();
  source.entries.set(1, {
    sequence: 2,
    def: DEF + 1,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  assert.deepEqual(translation(1, 1)[1], [0, 5, 0]);
  assert.equal(poses.stats.mismatched, 1);
});

test("a unit gone from the frame gives its range back", () => {
  const { poses } = setup();
  poses.update(units([1, 2]));
  assert.equal(poses.stats.tracked, 2);
  poses.update(units([2]));
  assert.equal(poses.stats.tracked, 1);
  assert.equal(poses.baseOf(1, DEF), 0); // the rest pose again
});

test("a model added later poses its units at once", () => {
  const source = new FakeSource();
  const poses = new UnitPoses(source, new PaletteStore(256), 16);
  source.entries.set(1, {
    sequence: 2,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  assert.equal(poses.baseOf(1, DEF), -1);
  poses.addModel(DEF, PARENTS, OFFSETS);
  poses.adopt(units([1]), DEF);
  assert.equal(poses.baseOf(1, DEF), 2);
  assert.equal(poses.stats.unitsRead, 1);
});

test("switched off, every unit is drawn in the rest pose", () => {
  const { source, poses, translation } = setup();
  source.entries.set(1, {
    sequence: 2,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  poses.enabled = false;
  assert.equal(poses.baseOf(1, DEF), 0);
  assert.deepEqual(translation(1, 1)[1], [0, 5, 0]);
});

test("the liveliest unit is one whose pieces changed in the latest frame", () => {
  const { source, poses } = setup();
  source.entries.set(1, {
    sequence: 2,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([2, 1]));
  assert.equal(poses.liveliest(units([2, 1])), 1);
  poses.update(units([2, 1]));
  assert.equal(poses.liveliest(units([2, 1])), -1);
});

const only = (...ids: number[]) => ({ has: (id: number) => ids.includes(id) });

test("units not wanted are not read", () => {
  const { source, poses } = setup();
  source.entries.set(1, {
    sequence: 2,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  source.entries.set(2, {
    sequence: 2,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1, 2]), only(2));
  assert.deepEqual([poses.stats.unitsRead, poses.baseOf(1, DEF)], [1, 0]);
});

test("a unit wanted again is caught up to its pose now, without interpolating from the old one", () => {
  const { source, poses, translation } = setup();
  source.entries.set(1, {
    sequence: 2,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  source.entries.set(1, {
    sequence: 4,
    def: DEF,
    pieces: [
      [3, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]), only());
  assert.deepEqual(translation(1, 1)[1], [1, 6, 0]); // skipped: as it was
  poses.catchUp(units([1]), Uint32Array.of(1), 1);
  assert.deepEqual(translation(1, 1), [
    [3, 6, 0],
    [3, 6, 0],
  ]);
});

test("catching up leaves units that were never skipped alone", () => {
  const { source, poses } = setup();
  source.entries.set(1, {
    sequence: 2,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  poses.catchUp(units([1]), Uint32Array.of(1), 1);
  assert.equal(poses.stats.totalUnitsRead, 1);
});

test("after a restart each unit's pose starts afresh from its next pieces", () => {
  const { source, poses, translation } = setup();
  const pieces = (sequence: number, x: number) =>
    source.entries.set(1, {
      sequence,
      def: DEF,
      pieces: [
        [x, 0, 0],
        [0, 6, 0],
      ],
    });
  pieces(2, 1);
  poses.update(units([1]));
  pieces(4, 2);
  poses.update(units([1]));
  poses.restart();
  pieces(6, 9);
  poses.update(units([1]));
  assert.deepEqual(translation(1, 1), [
    [9, 6, 0],
    [9, 6, 0],
  ]);
});

test("after a restart a unit whose pieces did not change holds its pose", () => {
  const { source, poses, translation } = setup();
  source.entries.set(1, {
    sequence: 2,
    def: DEF,
    pieces: [
      [1, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  source.entries.set(1, {
    sequence: 4,
    def: DEF,
    pieces: [
      [2, 0, 0],
      [0, 6, 0],
    ],
  });
  poses.update(units([1]));
  poses.restart();
  poses.update(units([1]));
  assert.deepEqual(translation(1, 1), [
    [2, 6, 0],
    [2, 6, 0],
  ]);
});

test("posing a unit whose pieces move allocates nothing", () => {
  const { palette } = setup();
  const words = new Uint32Array(8);
  const source: PieceSource = {
    pieceSequence: () => words[0] as number,
    readPieces: (_, into) => {
      into.words.set(words);
      into.sequence = words[0] as number;
      into.count = 2;
      into.unitDefId = DEF;
      return true;
    },
  };
  const poses = new UnitPoses(source, palette, 16);
  poses.addModel(DEF, PARENTS, OFFSETS);
  const one = units([1]);
  const move = () => {
    words[0] = ((words[0] as number) + 2) & 0xffff; // the sequence, and both pieces' records
    words[4] = words[0] as number;
    poses.update(one);
  };
  assert.ok(bytesPerCall(move) < NO_ALLOCATION);
});
