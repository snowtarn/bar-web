import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { InterfaceReader, PieceCopy } from "../reader/interface-reader.ts";
import { PIECE_ANGLE_STEP, PIECE_TRANSLATION_STEP } from "../reader/layout.ts";
import {
  type EngineUnit,
  parentsOf,
  parsePieceDump,
  pieceErrors,
} from "../testing/engine-piece-dump.ts";
import {
  composePieces,
  decodePiece,
  eulerQuaternion,
  restPiece,
  TRANSFORM_FLOATS,
} from "./pieces.ts";

const FIXTURE = new URL(
  "../../../../../tests/fixtures/render-interface/v13-block.bin",
  import.meta.url,
);

// Unit 1's three pieces as the engine side wrote them into the fixture, decoded.
function fixturePieces(): Float32Array {
  const bytes = readFileSync(FIXTURE);
  const reader = new InterfaceReader(bytes.buffer.slice(bytes.byteOffset), 0);
  const copy = new PieceCopy();
  assert.equal(reader.readPieces(1, copy), true);
  const out = new Float32Array(copy.count * TRANSFORM_FLOATS);
  for (let i = 0; i < copy.count; i++) decodePiece(copy.words, i, out, i * TRANSFORM_FLOATS);
  return out;
}

function piece(all: Float32Array, i: number): number[] {
  return [...all.subarray(i * TRANSFORM_FLOATS, (i + 1) * TRANSFORM_FLOATS)];
}

function assertClose(actual: number[], expected: number[], tolerance = 1e-4): void {
  assert.equal(actual.length, expected.length);
  actual.forEach((a, i) => {
    assert.ok(Math.abs(a - (expected[i] as number)) <= tolerance, `${actual} vs ${expected}`);
  });
}

test("decodes a translation with the identity rotation", () => {
  assertClose(piece(fixturePieces(), 0), [0, 0, 0, 1, 1, 2, 3, 0]);
});

function quaternion(x: number, y: number, z: number): number[] {
  const q = new Float32Array(4);
  eulerQuaternion(x, y, z, q, 0);
  return [...q];
}

test("decodes Euler angles into the engine's rotation", () => {
  const step = Math.PI / 32768;
  const expected = quaternion(2608 * step, -10430 * step, 0); // 0.25 and -1 radians, quantised
  assertClose(piece(fixturePieces(), 1), [...expected, 0, 4, 0, 0]);
});

test("decodes a half turn about x and the hidden flag", () => {
  // the record holds -32768 (-pi): the quaternion of -pi about x, the same rotation as +pi
  assertClose(piece(fixturePieces(), 2), [-1, 0, 0, 0, 0, 0, -2.5, 1]);
});

test("a turn about y alone is that angle about y (FromEulerYPRNeg(-angles))", () => {
  assertClose(quaternion(0, 1, 0), [0, Math.sin(0.5), 0, Math.cos(0.5)]);
});

test("angles about y and x make the yaw then the pitch: q = qy · qx", () => {
  const [sy, cy, sp, cp] = [Math.sin(0.3), Math.cos(0.3), Math.sin(0.2), Math.cos(0.2)];
  assertClose(quaternion(0.4, 0.6, 0), [cy * sp, cp * sy, -sy * sp, cy * cp]);
});

test("the rest pose is the offset with no rotation", () => {
  const out = new Float32Array(8);
  restPiece([1, 2, 3], out, 0);
  assert.deepEqual([...out], [0, 0, 0, 1, 1, 2, 3, 0]);
});

test("composes a child into its parent's turned space", () => {
  const s = Math.SQRT1_2;
  // parent turned 90 degrees about y at (10, 0, 0); child 1 along x, hidden
  const local = Float32Array.from([0, s, 0, s, 10, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1]);
  const out = new Float32Array(16);
  composePieces(local, 0, Int32Array.from([-1, 0]), out, 0);
  assertClose(piece(out, 0), [0, s, 0, s, 10, 0, 0, 0]);
  // x turns onto -z
  assertClose(piece(out, 1), [0, s, 0, s, 10, 0, -1, 1]);
});

test("composes rotations parent first", () => {
  const s = Math.SQRT1_2;
  // parent 90 degrees about y, child 90 degrees about x: q = qy · qx
  const local = Float32Array.from([0, s, 0, s, 0, 0, 0, 0, s, 0, 0, s, 0, 0, 0, 0]);
  const out = new Float32Array(16);
  composePieces(local, 0, Int32Array.from([-1, 0]), out, 0);
  assertClose(piece(out, 1), [0.5, 0.5, -0.5, 0.5, 0, 0, 0, 0]);
});

// A tank (armflash) in the 1v1 at frame 11,014 as the engine has it: its
// turret turned by 5.856 rad about y (the script's value), the engine's own
// model-space transform of every piece (the recording build's piece dump:
// `replay record --piece-dump 11014` on the 1v1, the unit's lines of its engine log).
function engineTank(): EngineUnit {
  const log = readFileSync(
    new URL(
      "../../../../../tests/fixtures/render-interface/engine-pieces-armflash.log",
      import.meta.url,
    ),
    "utf8",
  );
  const unit = parsePieceDump(log.split("\n")).get(11014)?.get(16085);
  assert.ok(unit);
  return unit;
}

// The unit's piece records as the exporter quantises them (RenderInterfacePieces.cpp).
function recordsOf(unit: EngineUnit): Uint32Array {
  const words = new Uint32Array(unit.pieces.length * 4);
  const half = (v: number) => v & 0xffff;
  const t = (v: number) => half(Math.floor(v / PIECE_TRANSLATION_STEP + 0.5));
  const r = (v: number) => half(Math.floor(v / PIECE_ANGLE_STEP + 0.5));
  unit.pieces.forEach((p, i) => {
    const [tx, ty, tz] = p.pos as [number, number, number];
    const [rx, ry, rz] = p.rot as [number, number, number];
    words.set(
      [t(tx) | (t(ty) << 16), t(tz) | (r(rx) << 16), r(ry) | (r(rz) << 16), p.visible ? 0 : 1],
      i * 4,
    );
  });
  return words;
}

test("a turned turret composes to the engine's own model-space transforms", () => {
  const unit = engineTank();
  const words = recordsOf(unit);
  const local = new Float32Array(unit.pieces.length * TRANSFORM_FLOATS);
  for (let i = 0; i < unit.pieces.length; i++) decodePiece(words, i, local, i * TRANSFORM_FLOATS);
  const out = new Float32Array(local.length);
  composePieces(local, 0, parentsOf(unit), out, 0);
  for (const e of pieceErrors(unit, out)) {
    assert.ok(e.degrees < 0.01, `${e.name}: ${e.degrees.toFixed(3)} degrees from the engine's`);
    assert.ok(e.elmos < 0.1, `${e.name}: ${e.elmos.toFixed(3)} elmos from the engine's`);
  }
});
