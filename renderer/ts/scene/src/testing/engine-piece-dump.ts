// The engine's own model-space piece transforms, as the recording build's piece
// dump writes them to the engine log (one line per unit, weapon, builder and piece;
// engine/recoil/recorder/RecorderPieceDump.cpp, `replay record --piece-dump FRAMES`),
// and how far a renderer's composed transforms are from them. For the tests that
// hold a piece of such a log as a fixture
// (tests/fixtures/render-interface/engine-pieces-armflash.log).
import { TRANSFORM_FLOATS } from "../models/pieces.ts";

export interface EnginePiece {
  index: number;
  name: string;
  parent: number;
  visible: boolean;
  pos: number[]; // what the script set, relative to the parent
  rot: number[]; // radians
  q: number[]; // model space: x y z w
  t: number[];
}

export interface EngineWeapon {
  weapon: number;
  aimFrom: number;
  muzzle: number;
  target: number[];
  muzzlePos: number[];
  wantedDir: number[];
  angleGood: boolean;
}

export interface EngineUnit {
  frame: number;
  id: number;
  def: number;
  name: string;
  pos: number[];
  speed: number; // NaN when the unit line gives none
  pieceCount: number;
  weapons: EngineWeapon[];
  pieces: EnginePiece[];
}

const PREFIX = "[Recorder] ";
const numbers = (words: string[]) => words.map(Number);

/** Every unit of every dump in the log, by frame and unit id. */
export function parsePieceDump(lines: Iterable<string>): Map<number, Map<number, EngineUnit>> {
  const frames = new Map<number, Map<number, EngineUnit>>();
  for (const line of lines) {
    const at = line.indexOf(PREFIX);
    if (at < 0) continue;
    const w = line
      .slice(at + PREFIX.length)
      .trim()
      .split(/\s+/);
    if (!(w[0] ?? "").startsWith("pieceDump")) continue;
    const frame = Number(w[1]);
    const units = frames.get(frame) ?? new Map<number, EngineUnit>();
    frames.set(frame, units);
    readLine(w, frame, units);
  }
  return frames;
}

function readLine(w: string[], frame: number, units: Map<number, EngineUnit>): void {
  const id = Number(w[3]);
  if (w[0] === "pieceDump" && w[2] === "unit") {
    units.set(id, {
      frame,
      id,
      def: Number(w[5]),
      name: w[6] as string,
      pos: numbers(w.slice(8, 11)),
      speed: valueAfter(w, "speed"), // elmos per frame
      pieceCount: valueAfter(w, "pieces"),
      weapons: [],
      pieces: [],
    });
    return;
  }
  const unit = units.get(id);
  if (!unit) return;
  if (w[0] === "pieceDumpWeapon") unit.weapons.push(weaponOf(w));
  if (w[0] === "pieceDumpPiece") unit.pieces.push(pieceOf(w));
}

// The number after the word `key` (NaN if the line has none).
function valueAfter(w: string[], key: string): number {
  const at = w.indexOf(key);
  return at < 0 ? Number.NaN : Number(w[at + 1]);
}

function weaponOf(w: string[]): EngineWeapon {
  return {
    weapon: Number(w[5]),
    aimFrom: Number(w[7]),
    muzzle: Number(w[9]),
    target: numbers(w.slice(11, 14)),
    muzzlePos: numbers(w.slice(15, 18)),
    wantedDir: numbers(w.slice(19, 22)),
    angleGood: w[23] === "1",
  };
}

function pieceOf(w: string[]): EnginePiece {
  return {
    index: Number(w[5]),
    name: w[6] as string,
    parent: Number(w[8]),
    visible: w[10] === "1",
    pos: numbers(w.slice(12, 15)),
    rot: numbers(w.slice(16, 19)),
    q: numbers(w.slice(20, 24)),
    t: numbers(w.slice(25, 28)),
  };
}

export interface PieceError {
  index: number;
  name: string;
  degrees: number; // angle between the two rotations
  elmos: number; // distance between the two translations
}

/** The angle in degrees between two unit quaternions (either sign), from a · b* (precise near 0). */
export function rotationDegrees(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const [ax, ay, az, aw] = [a[0], a[1], a[2], a[3]] as number[];
  const [bx, by, bz, bw] = [
    -(b[0] as number),
    -(b[1] as number),
    -(b[2] as number),
    b[3] as number,
  ];
  const x = aw * bx + bw * ax + (ay * bz - az * by);
  const y = aw * by + bw * ay + (az * bx - ax * bz);
  const z = aw * bz + bw * az + (ax * by - ay * bx);
  const w = aw * bw - (ax * bx + ay * by + az * bz);
  return (2 * Math.atan2(Math.hypot(x, y, z), Math.abs(w)) * 180) / Math.PI;
}

/** Each piece of `unit` against `composed` (model space, TRANSFORM_FLOATS per piece). */
export function pieceErrors(unit: EngineUnit, composed: Float32Array): PieceError[] {
  return unit.pieces.map((p) => {
    const at = p.index * TRANSFORM_FLOATS;
    const q = composed.subarray(at, at + 4);
    const dx = (composed[at + 4] as number) - (p.t[0] as number);
    const dy = (composed[at + 5] as number) - (p.t[1] as number);
    const dz = (composed[at + 6] as number) - (p.t[2] as number);
    return {
      index: p.index,
      name: p.name,
      degrees: rotationDegrees(q, p.q),
      elmos: Math.hypot(dx, dy, dz),
    };
  });
}

/** The parents of the unit's pieces, as the engine has them (-1 for the root). */
export function parentsOf(unit: EngineUnit): Int32Array {
  return Int32Array.from(unit.pieces.map((p) => p.parent));
}
