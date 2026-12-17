import assert from "node:assert/strict";
import { test } from "node:test";
import { HeaderField } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import type { RawFrame } from "./raw.ts";
import { PlayerStabiliser } from "./stable-players.ts";

const PLAYERS_AT = 1000;
const RECORD_BYTES = 64;

// The players table: the 16-byte header (sequence, count, record bytes, records offset),
// then one record with the CPU usage at byte 12.
function table(sequence: number, cpu: number, ping = 0): Uint8Array {
  const bytes = new Uint8Array(16 + RECORD_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, sequence, true);
  view.setUint32(4, 1, true);
  view.setUint32(8, RECORD_BYTES, true);
  view.setUint32(12, 16, true);
  view.setFloat32(16 + 12, cpu, true);
  view.setUint32(16 + 16, ping, true);
  return bytes;
}

function frame(frame: number, patches: { offset: number; bytes: Uint8Array }[]): RawFrame {
  return { frame, recordBytes: 0, record: new Uint8Array(0), patches, tracks: [] };
}

function header(): Uint8Array {
  const bytes = new Uint8Array(256);
  new DataView(bytes.buffer).setUint32(HeaderField.playersOffset, PLAYERS_AT, true);
  return bytes;
}

function changedName(bytes: Uint8Array): Uint8Array {
  bytes[16 + 32] = 65; // the first byte of the player's name
  return bytes;
}

const cpuOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset).getFloat32(28, true);
const sequenceOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);

test("two runs that differ in CPU usage and sequence give the same frames", () => {
  const run = (cpu: number[], sequences: number[]) => {
    const s = new PlayerStabiliser();
    const out = [
      s.apply(
        frame(0, [
          { offset: 0, bytes: header() },
          { offset: PLAYERS_AT, bytes: table(sequences[0] ?? 0, cpu[0] ?? 0) },
        ]),
      ),
    ];
    for (let i = 1; i < cpu.length; i++)
      out.push(
        s.apply(frame(i, [{ offset: PLAYERS_AT, bytes: table(sequences[i] ?? 0, cpu[i] ?? 0) }])),
      );
    return out;
  };
  const a = run([0.1, 0.2, 0.3], [2, 4, 6]);
  const b = run([0.5, 0.5, 0.9], [2, 4, 8]);
  assert.deepEqual(
    a.map((f) => f.patches.length),
    b.map((f) => f.patches.length),
  );
  assert.deepEqual(a.at(-1)?.patches.at(-1)?.bytes, b.at(-1)?.patches.at(-1)?.bytes);
});

test("a write that only changed the CPU usage is dropped", () => {
  const s = new PlayerStabiliser();
  s.apply(
    frame(0, [
      { offset: 0, bytes: header() },
      { offset: PLAYERS_AT, bytes: table(2, 0.1) },
    ]),
  );
  const out = s.apply(frame(1, [{ offset: PLAYERS_AT, bytes: table(4, 0.9) }]));
  assert.equal(out.patches.length, 0);
});

test("a real change is kept, with the next even sequence and no CPU usage or ping", () => {
  const s = new PlayerStabiliser();
  s.apply(
    frame(0, [
      { offset: 0, bytes: header() },
      { offset: PLAYERS_AT, bytes: table(2, 0.1) },
    ]),
  );
  const out = s.apply(frame(1, [{ offset: PLAYERS_AT, bytes: table(8, 0.9, 40) }]));
  assert.equal(out.patches.length, 0, "only the ping changed");
  const again = s.apply(frame(2, [{ offset: PLAYERS_AT, bytes: changedName(table(10, 0.9, 40)) }]));
  const bytes = again.patches[0]?.bytes as Uint8Array;
  assert.equal(sequenceOf(bytes), 4);
  assert.equal(cpuOf(bytes), 0);
});

test("other patches pass through", () => {
  const s = new PlayerStabiliser();
  const other = { offset: 4, bytes: Uint8Array.of(1, 2, 3, 4) };
  const out = s.apply(frame(0, [{ offset: 0, bytes: header() }, other]));
  assert.deepEqual(out.patches[1], other);
});
